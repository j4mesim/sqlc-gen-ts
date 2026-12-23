# sqlc-gen-typescript

Write SQL, get typed TypeScript functions, for PostgreSQL with [node-postgres](https://node-postgres.com) (`pg`), MySQL with [mysql2](https://github.com/sidorares/node-mysql2), and SQLite with [better-sqlite3](https://github.com/WiseLibs/better-sqlite3). This is a plugin for [sqlc](https://sqlc.dev): sqlc checks your queries against your schema, and the plugin writes the TypeScript that runs them, formatted by your project's own Prettier.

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

## Why another one

- **The types are true.** Each column is decoded by the type sqlc knows. `pg`'s own parsers are global, and `pg.types.setTypeParser` anywhere in an app changes them; generated code doesn't use them. Nor does it depend on the settings of a mysql2 connection. SQLite lets any column hold any value, so each value is checked.
- **What the types rule out is an error.** A null where sqlc promised none, an enum value the code doesn't know, or several rows for `:one` throws a `DecodeError`.
- **It satisfies Prettier.** The plugin loads the Prettier installed in your project, with your config, your plugins and `.editorconfig`.
- **It passes strict checks.** The output has no `any` and no `!`, compiles with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`, and is linted here with typescript-eslint's `strictTypeChecked` and `stylisticTypeChecked`, except that it writes `type` and not `interface`.
- **Tables and enums are shared types.** Every query that returns a whole `author` returns the same `Author`.

## Use it

It isn't on npm yet. Clone it, run `npm ci && npm run build`, and point `sqlc.yaml` at it (tested with sqlc 1.31.1 and Node 22):

```yaml
version: '2'
plugins:
  - name: ts
    process:
      cmd: /path/to/sqlc-gen-typescript/bin/sqlc-gen-typescript
    env: [PATH] # so that it finds node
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

Run `sqlc generate` in the folder of `sqlc.yaml`, not with `-f` from another: a plugin isn't told where the config is, and needs it to find your Prettier config. The generated files need only `pg` and `@types/pg`, or `mysql2`, or `better-sqlite3`. [`example/`](example) has every feature for each database, and [the tests](test) call every query.

## What you get

| Query | Returns |
|---|---|
| `:one` | the row, or `undefined` |
| `:many` | an array of rows |
| `:exec` | nothing |
| `:execrows` | how many rows changed |
| `:execlastid` | MySQL only: the new row's `auto_increment`, as a `bigint` column is, so a `string` without an override |

- A query that returns a whole table gives that table's type. Any other gives `<Query>Row`. One column gives the bare value, even when it is the table's only one.
- `sqlc.embed` and `sqlc.narg` work. For a list, write `= any(@ids::uuid[])` in PostgreSQL and `in (sqlc.slice(ids))` in MySQL and SQLite. An empty list finds nothing, and `not in` it finds everything.
- A query may be called `Delete`: `import * as author from './db/author.sql'`, then `author.delete(pool)`.
- Two columns with one name become `id` and `id2`.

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
| anything else | refused without an override |

| SQLite | TypeScript |
|---|---|
| `integer`, `int`, `smallint`, `tinyint` | `number`; one that would be rounded throws |
| `bigint`, `int8` | `string` |
| `boolean` | `boolean`, stored as 0 or 1 |
| `real`, `double`, `float`, `decimal`, `numeric` | `number`, as SQLite has no exact decimals |
| `text`, `varchar`, `date`, `datetime`, `timestamp` | `string` |
| `json` | `unknown`, stored as text |
| `blob` | `Buffer` |
| anything else | refused without an override, as SQLite takes any name for a type |

## Options

- **`overrides`** replace a type, for every column of a `db_type` or for one `column` (`table.column`). In an array column, they apply to each item.
  - `type`: the TypeScript type.
  - `from`: where to import `type`, `decode` and `encode` from, as written in the generated files. Built-in names such as `number`, `Date` and `BigInt` are never imported.
  - `decode`: a function that is given what the column would have been without the override. Without one, the value is only asserted to be a `type`.
  - `encode`: the way back, for parameters.
  - `raw: true`: skips the usual conversion, so `decode` is given PostgreSQL's text, or what the driver gives: a `string`, `number` or `Buffer`, and from SQLite also a `bigint`; `encode` returns what is sent.

  A table or an enum outside the default schema is written with its schema, as in `archive.sample.ids`.
- **`import_extension`**: `none` (default), `js` or `ts`, for imports between generated files.
- **`omit_unused_models`**: `true` writes only the tables and enums that a query returns. Use it with one `sql` block for each part of an app.
- **`initialisms`**: words written in capitals. With `[url]`, `image_url` becomes `imageURL`.

## Good to know

- sqlc sometimes says a column is never null when it can be, as with a cast `max(...)` over no rows. That row throws. So does a scalar subquery that finds nothing.
- sqlc guesses the type of some expressions wrong, as with `nullif(...)` and sums of a `bigint`. When the value doesn't fit the type, the row throws. A cast fixes it.
- An override of a `column` is lost through a CTE, where sqlc no longer says which column it was.
- Embedding one table twice gives `author` and `author2`; sqlc doesn't pass on the aliases.
- `sqlc.embed` of a table after `left join` throws for a row without a match, and so can columns of a `left join lateral`: sqlc doesn't say that they can be null. List the columns instead of the embed.
- Refused, with the query's name: `:copyfrom`, `:batch*`, `:execresult`, `:execlastid` where there is `returning`, and values whose type sqlc can't tell.

Only PostgreSQL:

- An array that holds a null throws: sqlc doesn't say when one can.
- An override of a `column` reaches a parameter only when sqlc knows its column, as in `where author = @author`. It doesn't in `any(@authors::uuid[])`.
- `infinity` doesn't fit in a `Date` and throws. If you store it, or need microseconds, override `timestamptz` with `type: string` and `raw: true`.
- Dates and times need PostgreSQL's `DateStyle` to be ISO, which is the default.
- Arrays of an extension's type are read as split by commas. The known exceptions, `box`, `geometry` and `geography`, are refused.
- Arrays of arrays are refused.

Only MySQL:

- Write `sqlc.arg(name)` or `?`. `@name` is a variable of MySQL's own, and sqlc leaves it as it is.
- sqlc 1.31.1 loses some parameters: a `sqlc.arg` in a `with` or in the `join` of an `update`, where a `?` works, and all but the first of `in (?, ?)`. Those queries are refused.
- sqlc can't tell the type of `sum`, `max`, `if` and others: write `cast(sum(pages) as signed)`.
- `:execrows` counts the rows that matched, even if they already held the new values, and an `on duplicate key update` that changes a row counts as 2.
- A `float` comes back as the nearest `number`: 0.1 is 0.10000000149011612.
- Queries are prepared statements, and a list of another length is another statement. If lists vary a lot, set mysql2's `maxPreparedStatements`.
- A `set` with only one possible value looks like an `enum` to a plugin, so an empty one throws.

Only SQLite:

- better-sqlite3 is the only driver. Others, such as `node:sqlite` and D1, don't take the same calls.
- sqlc 1.31.1 loses some parameters: those of `on conflict` (use `excluded`), and all but the first of `in (?, ?)`. Those queries are refused.
- A `?` without a number beside `sqlc.slice` is refused, because sqlc numbers them wrong. Name every parameter.
- Each item of a list is a parameter, and SQLite takes 32766 of them. For more, pass one JSON text to `json_each`.
- A `date` column that holds nothing but a year, or seconds since 1970, holds a number and throws. Override it with `raw: true`.

## Work on it

```sh
bash scripts/setup.sh                    # installs the packages and the pinned sqlc
bash scripts/build-and-test.sh           # builds, then runs every example query on its database (PostgreSQL and MySQL in Docker)
bash scripts/build-and-test.sh mutants   # checks that the tests notice each bug in scripts/mutants.txt
```

## Licence

[MIT](LICENSE). `src/proto/codegen.proto` is copied from sqlc, under [sqlc's MIT licence](src/proto/LICENSE).
