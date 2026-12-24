# sqlc-gen-ts

[![npm](https://img.shields.io/npm/v/sqlc-gen-ts.svg)](https://www.npmjs.com/package/sqlc-gen-ts)
[![license](https://img.shields.io/npm/l/sqlc-gen-ts.svg)](LICENSE)
[![CI](https://github.com/j4mesim/sqlc-gen-ts/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/j4mesim/sqlc-gen-ts/actions/workflows/ci.yml?query=branch%3Amain)

Write SQL, get typed TypeScript functions, for PostgreSQL with [node-postgres](https://node-postgres.com) (`pg`), MySQL with [mysql2](https://github.com/sidorares/node-mysql2), and SQLite with [better-sqlite3](https://github.com/WiseLibs/better-sqlite3). This is a plugin for [sqlc](https://sqlc.dev): sqlc checks your queries against your schema, and the plugin writes the TypeScript that runs them.

```sql
-- name: SelectAuthor :one
select * from author where author = @author;
```

becomes

```ts
export async function selectAuthor(
	client: sqlc.Client,
	params: SelectAuthorParams,
): Promise<Author | undefined>;
```

`client` is a `Pool`, a `Client`, or a `PoolClient` inside a transaction, so the caller decides. For MySQL it is mysql2's `Pool`, `Connection` or `PoolConnection`, from `mysql2/promise`. For SQLite it is a `Database`, and the functions return without a promise.

## Limitations

- **Written by AI**, almost all of it. No person has reviewed every line.
- **Version 0.0.0.** Not proven in production, and any release may break your code.
- **One driver for each database:** `pg`, `mysql2` and `better-sqlite3`. Not `node:sqlite`, D1 or Postgres.js.
- **Tested with one version of sqlc**, 1.31.1, on Node 22.
- **Refused:** `:copyfrom`, `:batch*`, `:execresult`, arrays of arrays, and `:execlastid` outside MySQL.

sqlc doesn't tell a plugin everything:

- **Some nulls are missed**, as with a cast `max(...)` over no rows, or `sqlc.embed` after a `left join`. Those rows throw.
- **Some types are wrong**, as with `nullif(...)`. Add a cast.
- **Some types are missing**, as with `sum` and `max` in MySQL, and are `unknown`. Add a cast to get a type. With an override instead, they may still be `null`.
- **Some parameters are lost** in MySQL and SQLite: all but the first of `in (?, ?)`, `sqlc.arg` in a MySQL `with` or `update ... join`, and those of SQLite's `on conflict`. Those queries are refused.
- **Overrides of a `column` get lost** through a CTE, and for parameters such as `any(@ids::uuid[])`.

PostgreSQL:

- **Arrays that hold a null** throw.
- **Arrays of `box`, `geometry` and `geography`** are refused. Those of other extension types are split at commas, which may be wrong.
- **`infinity` throws and microseconds are dropped**, as a `Date` can't hold them. Override `timestamptz` with `type: string` and `raw: true`.
- **`DateStyle` must be ISO**, which is the default.

MySQL:

- **`@name` doesn't work**, as it is a variable of MySQL's own. Write `sqlc.arg(name)`.
- **A `float` isn't exact:** 0.1 comes back as 0.10000000149011612.
- **A `set` with one possible value** is taken for an `enum`, so an empty one throws.
- **Each length of a list is another prepared statement.** If lists vary a lot, set mysql2's `maxPreparedStatements`.

SQLite:

- **At most 32766 items in a list.** For more, pass one JSON text to `json_each`.
- **A plain `?` beside `sqlc.slice`** is refused. Name every parameter.
- **Dates stored as numbers** throw, such as seconds since 1970. Override them with `raw: true`.

## Compared with sqlc-gen-typescript

[sqlc-gen-typescript](https://github.com/sqlc-dev/sqlc-gen-typescript) is sqlc's own plugin. It is a sandboxed WASM file that works anywhere. This one is a dev dependency that uses your project's own tools.

| | sqlc-gen-ts | sqlc-gen-typescript 0.1.3 |
|---|---|---|
| Install | `npm install -D sqlc-gen-ts` | a URL in `sqlc.yaml` |
| Generating needs Node | yes | no |
| Runs in sqlc's sandbox | no | yes |
| PostgreSQL | `pg` | `pg`, Postgres.js |
| MySQL | `mysql2` | `mysql2` |
| SQLite | `better-sqlite3` | `better-sqlite3` |
| `:execrows` | yes | no |
| Overrides of types | yes | no |
| Formats with your Prettier and its config | if you ask | no |
| A query that returns a whole table | the table's type, shared | a type for each query |
| A value that isn't what sqlc said | throws | isn't checked |

Choose theirs for Postgres.js, for the sandbox, or to generate without Node.

## Why another one

- **The types are true.** Each column is decoded by the type sqlc knows. `pg`'s own parsers are global, and `pg.types.setTypeParser` anywhere in an app changes them; generated code doesn't use them. Nor does it depend on the settings of a mysql2 connection. SQLite lets any column hold any value, so each value is checked.
- **What the types rule out is an error.** A null where sqlc promised none, an enum value the code doesn't know, or several rows for `:one` throws a `DecodeError`.
- **It passes strict checks.** The output has no `any` and no `!`, compiles with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`, and is linted here with typescript-eslint's `strictTypeChecked` and `stylisticTypeChecked`, except that it writes `type` and not `interface`.
- **Tables and enums are shared types.** Every query that returns a whole `author` returns the same `Author`.

## Use it

Install [sqlc](https://docs.sqlc.dev/en/latest/overview/install.html) and the plugin:

```sh
npm install -D sqlc-gen-ts
```

Name it in `sqlc.yaml`:

```yaml
version: '2'
plugins:
  - name: ts
    process:
      cmd: sqlc-gen-ts
    env: [PATH] # so that it finds Node
sql:
  - engine: postgresql # or mysql, or sqlite
    schema: schema.sql
    queries: queries
    codegen:
      - plugin: ts
        out: src/db
        options:
          overrides:
            - db_type: bigint
              type: bigint
              decode: BigInt
```

Run sqlc from a script in `package.json`, as npm then finds the plugin in `node_modules`:

```json
"scripts": { "generate": "sqlc generate" }
```

The generated files need only `pg` and `@types/pg`, or `mysql2`, or `better-sqlite3`. [`example/`](example) has every feature for each database, and [the tests](test) call every query.

## What you get

| Query | Returns |
|---|---|
| `:one` | the row, or `undefined` |
| `:many` | an array of rows |
| `:exec` | nothing |
| `:execrows` | how many rows changed. MySQL counts rows that matched, and 2 for an `on duplicate key update` that changed one |
| `:execlastid` | MySQL only: the new row's `auto_increment`, as a `bigint` column is, so a `string` without an override |

- A query that returns a whole table gives that table's type. Any other gives `<Query>Row`. One column gives the bare value, even when it is the table's only one.
- `sqlc.embed` and `sqlc.narg` work. For a list, write `= any(@ids::uuid[])` in PostgreSQL and `in (sqlc.slice(ids))` in MySQL and SQLite. An empty list finds nothing, and `not in` it finds everything.
- A query may be called `Delete`: `import * as author from './db/author.sql'`, then `author.delete(pool)`.
- Two columns with one name become `id` and `id2`, and a table embedded twice becomes `author` and `author2`.

| PostgreSQL | TypeScript |
|---|---|
| `boolean` | `boolean` |
| `smallint`, `integer`, `real`, `double precision`, `oid` | `number` |
| `bigint`, `numeric` | `string`, because a `number` would round it |
| `timestamptz` | `Date`, to the millisecond |
| `date`, `time`, `timestamp`, `interval` | `string`, because they aren't an instant |
| `json`, `jsonb` | `unknown` |
| `bytea` | `Buffer` |
| an enum | a union of its values |
| an array | an array of the above |
| a nullable column | the above, or `null` |
| anything else | `string`, as PostgreSQL writes it |

| MySQL | TypeScript |
|---|---|
| `boolean`, `tinyint(1)` | `boolean`; a number other than 0 and 1 throws |
| `tinyint`, `smallint`, `mediumint`, `int`, `year`, `float`, `double` | `number` |
| `bigint`, `decimal` | `string`, because a `number` would round it |
| `date`, `datetime`, `timestamp`, `time` | `string`, as MySQL writes it in the connection's time zone |
| `char`, `varchar`, `text` | `string` |
| `json` | `unknown` |
| `binary`, `varbinary`, `blob`, `bit` | `Buffer` |
| `enum` | a union of its values |
| `set` | `string`, its values with commas between them |
| anything else | `unknown`, as mysql2 gives it |

| SQLite | TypeScript |
|---|---|
| `integer`, `int`, `smallint`, `tinyint` | `number`; one that would be rounded throws |
| `bigint`, `int8` | `string` |
| `boolean` | `boolean`, stored as 0 or 1 |
| `real`, `double`, `float`, `decimal`, `numeric` | `number`, as SQLite has no exact decimals |
| `text`, `varchar`, `date`, `datetime`, `timestamp` | `string` |
| `json` | `unknown`, stored as text |
| `blob` | `Buffer` |
| anything else | `unknown`, as better-sqlite3 gives it, with integers as `bigint` |

## Options

- **`overrides`** replace a type, for every column of a `db_type` or for one `column` (`table.column`). In an array column, they apply to each item.
  - `type`: the TypeScript type.
  - `from`: where to import `type`, `decode` and `encode` from, as written in the generated files. Built-in names such as `number`, `Date` and `BigInt` are never imported.
  - `decode`: a function that is given what the column would have been without the override. Without one, the value is only asserted to be a `type`.
  - `encode`: the way back, for parameters.
  - `raw: true`: skips the usual conversion, so `decode` is given PostgreSQL's text, or what the driver gives: a `string`, `number` or `Buffer`, and from SQLite also a `bigint`; `encode` returns what is sent.

  A table or an enum outside the default schema is written with its schema, as in `archive.sample.ids`.
- **`prettier`** formats the output with the Prettier 3 installed in your project, its plugins and `.editorconfig`.
  - `false` (default): the output is readable, but doesn't follow your style. Format it afterwards, with any tool.
  - `true`: uses the config that Prettier finds for the `out` folder.
  - a path, such as `.prettierrc.json`: uses that config file.

  Without it, `sqlc diff` reports every file you formatted afterwards. With it, run sqlc in the folder of `sqlc.yaml`, as a plugin isn't told where that is.
- **`import_extension`**: `none` (default), `js` or `ts`, for imports between generated files.
- **`omit_unused_models`**: `true` writes only the tables and enums that a query returns. Use it with one `sql` block for each part of an app.
- **`initialisms`**: words written in capitals. With `[url]`, `image_url` becomes `imageURL`.

## Work on it

```sh
bash scripts/setup.sh                    # installs the packages and the pinned sqlc
bash scripts/build-and-test.sh           # builds, then runs every example query on its database (PostgreSQL and MySQL in Docker)
bash scripts/build-and-test.sh mutants   # checks that the tests notice each bug in scripts/mutants.txt
```

## Licence

[MIT](LICENSE). `src/proto/codegen.proto` is copied from sqlc, under [sqlc's MIT licence](src/proto/LICENSE).
