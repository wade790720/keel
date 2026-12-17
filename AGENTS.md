# AGENTS.md

Rules for every executor in this repo: Claude Code, Cursor, any other model, and people. Each rule below is a check that fails; the table at the end names it.

## Before you start

- Read `PRODUCT.md`. A change that serves nobody named there needs a person's go-ahead first.
- Work from a ticket in the format of `docs/tickets/TEMPLATE.md`. If its Expected Result cannot be checked as pass or fail, stop and sharpen it (`/pstack:sharpen`) before writing code.
- Work on a branch. Keep one ticket per branch and per PR.
- UI work: use the skills in `.claude/skills` (`better-ui`, `better-accessibility`, `vercel-react-best-practices`, `vercel-composition-patterns` and the rest); review a UI change with `/interface-review`.

## Commands

| Command                         | What it does                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------- |
| `pnpm dev`                      | api on :3310 and web on :5310 (PGlite in `apps/api/.data`, no database server needed) |
| `pnpm check`                    | lint, stack-check, rules-check, typecheck, tests, build                               |
| `pnpm e2e`                      | the user flows in a real browser, on their own ports (:3390, :5390)                   |
| `pnpm --filter api db:generate` | a new migration from `apps/api/src/db/tables.ts`                                      |

## Structure

- `packages/schema`: the contract. Web and api both import it; nothing else defines the shape of data that crosses the wire.
- `apps/api`: Hono. `apps/web`: React.
- In every app and package, the same files hold the same jobs, and the checks find them by path:
  - `src/api.ts` or `src/api/`: the only code that talks to the network; every response goes straight into `Schema.parse`.
  - `src/http.ts`: the only code that reads a request body, through `readBody(c, Schema)`.
  - `src/db/client.ts`: the only code that opens a database driver, through `openDb`.
- A package imports another only by its package name, and only packages its `package.json` declares.
- Unit tests sit next to the code as `*.test.ts` and run in `pnpm check`; user flows sit in `apps/web/e2e` and run in `pnpm e2e`.

## Growing the project

| To add                           | An agent does                                                                                                                                                                       | A person does                                                                                                              |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| A screen, a route, an endpoint   | Write it in the existing app, following Structure                                                                                                                                   | Review the PR                                                                                                              |
| A table or a column              | Change `src/db/tables.ts`, run `pnpm --filter api db:generate`, commit the new `.sql` and the journal                                                                               | Review the PR                                                                                                              |
| Removing a table or a column     | Stop reading it first, in its own PR; then write the removing migration                                                                                                             | List the migration's path in `stack.json` `destructiveMigrations`                                                          |
| A background job                 | `pnpm --filter api add pg-boss`; start it with the `postgres://` `DATABASE_URL`. In dev and tests, serve PGlite over the wire with pglite-socket, as `src/db/postgres.test.ts` does | Review the PR                                                                                                              |
| A package from `stack.json`      | `pnpm --filter <app> add <package>`                                                                                                                                                 | Nothing                                                                                                                    |
| A package not in `stack.json`    | Propose it in the report, with the reason                                                                                                                                           | Add it to the app's `allow` list in `stack.json`                                                                           |
| A second app or a shared package | Propose its name and purpose                                                                                                                                                        | Copy `apps/web` or `apps/api`, add its entry (`allow`, `scripts`) to `stack.json`; the rules above apply to it as they are |

## Done means

1. `pnpm check` exits 0, and `pnpm e2e` exits 0 when the change touches a screen or an API route.
2. New logic with a branch, a loop, a parser, money or security has a test that fails without the change.
3. A change to the database adds a new migration through `db:generate`. Migrations only add; a planned removal is listed, by path, by a person in `stack.json` `destructiveMigrations`.
4. Your report says what you did not verify.

## Never

- Change a gate. `scripts/gates.mjs` lists them. The guard blocks the edit before it runs, reports any gate that changed after each step, and CODEOWNERS requires a person's review. Propose the change in your report; a person makes it.
- Stop a process you did not start, or stop processes by name.
- Chain `git push` after another command, force push, or skip hooks.
- Put a secret in the repo. Secrets live in `.env` (ignored) and in the CI secret store.

## Ask a person first

- Anything that spends money or sends user data to a service not already in use.

## Rules and what enforces them

Each rule an agent broke more than once, and what now stops the next one. Add a row with `/pstack:correct` each time a person corrects an agent; a rule broken twice gets a check, not only a sentence.

| Rule                                                                               | Past mistake                                                             | Enforced by                                                                   |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Stop only PIDs you started                                                         |                                                                          | `scripts/guard.mjs`                                                           |
| Run `git push` alone, after reading the step before it                             |                                                                          | `scripts/guard.mjs`                                                           |
| No force push, hook skipping or discarded work                                     |                                                                          | `scripts/guard.mjs`                                                           |
| Agents do not change gates                                                         | (keel review) gates were editable through the shell, links and odd paths | `scripts/guard.mjs` before and after each step, CODEOWNERS, `rules-check.mjs` |
| Packages come only from `stack.json`, under their own names                        | (keel review) aliases and unlisted workspaces slipped through            | `scripts/stack-check.mjs`                                                     |
| `package.json` scripts stay as `stack.json` fixes them                             | (keel review) `check` was replaced with `echo ok`                        | `scripts/stack-check.mjs`                                                     |
| Package tsconfigs set only types, jsx, lib and include, and include all their code | (keel review) `noImplicitAny: false`, `exclude`                          | `scripts/rules-check.mjs`                                                     |
| No suppression comments, no skipped or focused tests                               | (keel review) `biome-ignore`, `it.skip`                                  | `scripts/rules-check.mjs`                                                     |
| Only `src/db/client.ts` opens the database, in every app                           | (keel review) `createRequire`, `pg/lib/...`                              | Biome `noRestrictedImports`, `scripts/rules-check.mjs`                        |
| Only `src/api.ts` or `src/api/` uses the network, and parses                       | (keel review) `window.fetch`, a cast instead of a parse                  | Biome `noRestrictedGlobals`, `scripts/rules-check.mjs`                        |
| Request bodies are parsed with the shared schema                                   | (keel review) `values(await c.req.json())`                               | `scripts/rules-check.mjs`                                                     |
| Migrations only add, and an existing one is never edited                           | (keel review) `DROP "title"`, `UPDATE`, an edited `0000_init.sql`        | `scripts/rules-check.mjs` (reads the SQL statements)                          |
| The production database path is tested                                             | (keel review) a broken `postgres://` branch passed every check           | `apps/api/src/db/postgres.test.ts`                                            |
| Overrides and patched versions are a person's call, with a reason                  | (keel review) an advisory with no upstream fix                           | `stack.json` `overrides`, `scripts/stack-check.mjs`                           |
| Required skills stay in the repo                                                   |                                                                          | `scripts/rules-check.mjs`                                                     |
| Data crossing the wire matches `packages/schema`                                   |                                                                          | `tsc`, runtime parse at both ends                                             |
