# sqlc-gen-typescript

- `src/plan.ts` turns sqlc's request into a `Plan`, with every refusal. `src/write.ts` turns the plan into TypeScript, with none. `src/format.ts` runs the project's Prettier over it.
- `runtime/sqlc.ts` is copied into every output folder as it is. It imports only types, from `pg`. Why: generated code needs no package of ours.
- Columns are decoded from text by their type, never by `pg`'s parsers. Why: those are global, so any app can change them.
- `example/generated/` is output. Change `src/`, `npm run build`, then `sqlc generate` in `example/`.
- A new feature gets a query in `example/` and a test that runs it. Why: text that looks right can still fail to compile, or come back wrong.
- A new check gets a line in `scripts/mutants.txt` that removes it. Why: a check no test notices can be lost silently.
- `src/proto/codegen_pb.ts` is `npm run proto`'s output for `codegen.proto`, copied from sqlc 1.31.1. CI regenerates it and the examples, and fails on any difference.
- Verify with `bash scripts/build-and-test.sh`, and with `mutants` when `src/` or `runtime/` changed.
