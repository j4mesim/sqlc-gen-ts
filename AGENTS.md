# sqlc-gen-ts

- `src/plan.ts` turns sqlc's request into a `Plan`, with every refusal. `src/write.ts` turns the plan into TypeScript, with none. `src/format.ts` runs the project's Prettier over it, if the `prettier` option asks for it, so what `write.ts` writes has to be readable already.
- All that differs between databases is an `Engine` (`src/engine.ts`): `src/postgres.ts`, `src/mysql.ts` and `src/sqlite.ts`. Why: `plan.ts` and `write.ts` then need no `if` for a database.
- The files in `runtime/` that an `Engine` names become one `sqlc.ts` in every output folder. They import only types, from the driver. Why: generated code needs no package of ours.
- Columns are decoded by their type from what the database sent, never by a driver's settings. Why: those are global, so any app can change them.
- `example/*/generated/` is output. Change `src/`, `npm run build`, then `sqlc generate` in `example/`.
- A new feature gets a query in `example/` and a test that runs it. Why: text that looks right can still fail to compile, or come back wrong.
- A new check gets a line in `scripts/mutants.txt` that removes it. Why: a check no test notices can be lost silently.
- `src/proto/codegen_pb.ts` is `npm run proto`'s output for `codegen.proto`, copied from sqlc 1.31.1. CI regenerates it and the examples, and fails on any difference.
- Verify with `bash scripts/build-and-test.sh`, and with `mutants` when `src/` or `runtime/` changed.
- A new limitation goes in the README's `## Limitations`, near the top, as one short bullet. Why: readers decide by it, so it mustn't be buried.
