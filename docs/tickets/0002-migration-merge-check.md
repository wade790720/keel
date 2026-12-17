# 0002: Two branches that each add a migration cannot both land unless the result is regenerated

## Why

With about 30 people working at once, two PRs that each add a table or a column will meet. drizzle-kit gives both migrations the next number (`0001_*`) and appends both to `meta/_journal.json` with the time each was generated (`when`). The drizzle migrator runs only the migrations whose `when` is later than the newest migration a database already ran. So if the later-generated branch is deployed first, the other branch's migration is skipped on that database, with no error. `pnpm check` passes today because `rules-check` only refuses edited or removed migrations.

Reproduced on 2026-12-17 with the real migrator on PGlite: main + `0001_add_tags` (`when` T+2s) migrated first, then the merged journal with `0001_add_price` (`when` T+1s) added. Result: columns `created_at, id, tags, title`, no `price`; 2 of 3 migrations recorded; no error.

PRODUCT.md is still empty; this serves the people building on keel.

## Scope

- `scripts/rules-check.mjs`, `scripts/rules-check.test.mjs`, `.github/workflows/ci.yml`, `AGENTS.md`: gates, so a person applies `docs/proposals/0002-migration-merge-check.patch`.
- `docs/` (this ticket and the patch): an agent writes these.

## Expected Result

- [ ] `pnpm check` fails, naming the journal, when `meta/_journal.json` has entries whose `when` does not strictly increase in file order.
- [ ] `pnpm check` fails when an entry's `idx` is not its position, or two entries share a number prefix (`0001_a`, `0001_b`).
- [ ] `pnpm check` fails when a `.sql` file has no journal entry, or a journal entry has no `.sql` file.
- [ ] CI fails when `pnpm --filter api db:generate` would write a new file, that is, when `tables.ts` and the migrations disagree (this also catches a snapshot chain broken by a merge).
- [ ] AGENTS.md says what to do on a migration conflict.
- [ ] A migration made by `db:generate` on an up-to-date branch still passes.

## Testing Guide

`scripts/rules-check.test.mjs` has one test per failing case above and one for a clean generate. The CI step is proved by a PR that edits `tables.ts` without running `db:generate`.

## Risks

Migrations. The check only reads; it changes no database. A false positive would block merges until a person adjusts the check.

## Not doing

- Renumbering or regenerating migrations automatically.
- Moving to drizzle-kit 1.0's folder-per-migration layout.

## Report

- Reproduced the skip (above).
- Patch: `docs/proposals/0002-migration-merge-check.patch` (rules-check, its tests, ci.yml, AGENTS.md). Apply with `git apply docs/proposals/0002-migration-merge-check.patch`.
- On a copy of `scripts/`: the two new tests fail on the old check and pass on the new one; every other test passes as before. The one exception, "this repo follows its own rules", fails on any copy run outside the repo. The patched check run on this repo exits 0. Biome reports nothing on the patched files.
- CI step: `db:generate` on this repo writes nothing; after adding a column to `tables.ts` without a migration, the step's `git status` sees the new `.sql`, snapshot and journal. The review's first suggestion, the pathspec `apps/*/migrations`, matched nothing and would never have failed; the patch uses `:(glob)apps/*/migrations/**`.
- `pnpm check` exit 0 on this branch.
- Not verified: the CI step on GitHub, and `git apply` against this repo (the guard refuses any command that names a gate path). The patch was made against copies taken from a clean checkout of `b05c2ff`.
