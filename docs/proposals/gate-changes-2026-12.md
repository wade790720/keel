# Proposed gate changes (December 2026 review)

An agent may not edit these files (`scripts/gates.mjs`); a person makes each change. Ordered by what breaks first. Each item names the evidence from the review.

## 1. Make the gates binding (GitHub settings, not files)

- Protect `main`: require the CI `check` job, require code-owner review, no admin bypass. Today `gh api repos/wade790720/keel/branches/main/protection` answers "Branch not protected", so CI and CODEOWNERS are advisory.
- In `ci.yml`, run `scripts/` and `stack.json` from the base branch (`git show origin/main:scripts/...`), and fail when the diff touches an `isGate()` path. Today a PR is checked by its own copy of the rules.

## 2. Agent worktrees break `pnpm check`

`.gitignore` and `biome.json` includes: add `.claude/worktrees/`. With a worktree present, `biome check .` stops on "Found a nested root configuration".

## 3. Migrations merged from two branches

In `rules-check.mjs`, for `meta/_journal.json`: `when` strictly increasing, `idx === i`, numeric prefixes unique. In CI: run `pnpm --filter api db:generate` and fail if `git status --porcelain apps/*/migrations` is not empty. In AGENTS.md: "on a migration conflict, delete yours, rebase, regenerate." Today a merged migration with an older `when` is skipped by the drizzle migrator on databases that already ran the newer one.

Also walk `migrations/**/*.sql` and fail when `migrations/` holds no SQL, so drizzle-kit 1.0's folder layout cannot make the check pass empty.

## 4. Proven bypasses of `code-rules.mjs` / `rules-check.mjs` / `stack-check.mjs`

Each passed `pnpm check` in the review:

- `Reflect.get(globalThis, computed)` and a global aliased to a variable (`const g = globalThis; g[x]`): flag computed keys on both.
- `node:http|https|net|tls|dgram|http2` imports outside `src/api*`; `new Image().src`.
- `c.req["js"+"on"]()`, `c.req.json.bind(c.req)()`, `c.req.raw.body`: flag any access, not only calls, to body readers on `req`.
- `drizzle-orm/pg-proxy` and other `drizzle-orm/<driver>`: widen `DRIVER` to every `drizzle-orm/*` but `pg-core`.
- Code under `src/dist/` escapes biome and rules-check but is compiled: apply SKIP_DIRS only outside `src/`.
- Skips: check every file, not only test files; treat computed members on `it`/`test`/`describe` as skips.
- `.js`/`.jsx` under `src`: reject, or set `allowJs` + `checkJs`.
- SQL: reject `DO`, `WITH … DELETE|UPDATE`, `ON CONFLICT … DO UPDATE`, `ALTER … TYPE` whatever the quoting.
- `.pnpmfile.cjs` / `.pnpmfile.mjs`: add to GATES and CODEOWNERS; stack-check fails if either exists (it smuggled a package past `--frozen-lockfile`).
- New: only `src/env.ts` reads `process.env` (ticket 0001 added the file).

## 5. guard.mjs: freeze it as a second line, fix its false positives

- Remove `pnpm npm npx yarn pnpx corepack` from READ_ONLY or recurse into `exec`/`dlx` (a real `pnpm exec node -e` edited `biome.json`).
- Re-snapshot gates when HEAD moves: today a teammate's gate change arriving by `git pull` makes the guard tell the agent to restore it.
- Read-only commands that mention a gate path (`cat apps/web/vite.config.ts`) are blocked.
- Stop chasing shell bypasses after this; the gate is CI plus branch protection.

## 6. Ten-year pins

- `.node-version` (e.g. `24`), CI `node-version-file: .node-version` instead of `lts/*`.
- `pnpm-workspace.yaml`: `minimumReleaseAge: 1440` explicitly (today it is pnpm's default).
- Pin actions and the gitleaks image by SHA/digest; Dependabot keeps them current.
- Move `pnpm audit` to a scheduled job that opens an issue, so one advisory does not turn every PR red.

## 7. Skills

- Vendor the pstack skills AGENTS.md and README use (`sharpen`, `correct`, …) into `.claude/skills/`, with `skills-lock.json` entries, or at least pin the marketplace in `.claude/settings.json` to a commit.
- `rules-check`: recompute each vendored skill's hash against `skills-lock.json`.

## 8. Team scale

- CODEOWNERS: GitHub teams instead of one handle; a `*` default owner; rules-check rejects keel's own handle in a client copy.
- Move the rules table out of AGENTS.md (a gate) into `docs/rules.md` (not a gate), with a check that each row's "Enforced by" names an existing file. Then `/pstack:correct` can add rows without waiting on a person.
- CI: split check / e2e / gitleaks into parallel jobs; cache `~/.cache/ms-playwright`.
- `stack.json`: add `knip` to `lint`; add `"next": "astro (apps/site)"` to `instead`; `@axe-core/playwright` to the web allow list.
- `playwright.config.ts`: run e2e against `vite build && vite preview`.

## 9. Bigger direction (decide, then ticket)

Ship `scripts/`, the biome preset, the base tsconfig and a reusable CI workflow as one versioned package, `@keel/rules`. Each client project is its own repo, keeps only its data (`stack.json` deltas, CODEOWNERS, PRODUCT.md), and gets rule fixes through Dependabot. Today every copy freezes its rules on the day it was copied.
