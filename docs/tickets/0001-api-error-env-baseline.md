# 0001: The API answers every failure in one shape, and reads its settings in one place

## Why

Agents adding routes each invent their own error handling and their own `process.env` reads. Today a thrown error or an unknown path returns Hono's plain-text default, the web client keeps only the status code, `API_PORT=` (empty) starts the api on a random port, and a request body has no size limit. PRODUCT.md is still empty; this serves the people building on keel.

## Scope

- `packages/schema/src/` (the `ApiError` contract)
- `apps/api/src/` (`env.ts`, `server.ts`, `app.ts`, `http.ts`, tests)
- `apps/web/src/api.ts` and its test
- No gate file (`scripts/`, `stack.json`, `biome.json`, configs, `.github/`, `AGENTS.md`).

## Expected Result

- [ ] An unknown `/api/...` path answers 404 with a JSON body `ApiError` accepts, `error: "not_found"`.
- [ ] A route that throws answers 500 with `error: "internal"` and no stack trace in the body.
- [ ] An invalid body answers 400 with `error: "invalid_body"` and `issues` naming the field.
- [ ] A body over 100 KB answers 413 with `error: "too_large"` and stores nothing.
- [ ] Every API response carries `X-Content-Type-Options: nosniff`.
- [ ] `API_PORT=` (empty) starts on 3310; `API_PORT=abc` stops at startup with an error naming `API_PORT`.
- [ ] The web client's error for a failed request carries the API's `error` code.
- [ ] `pnpm check` and `pnpm e2e` exit 0.

## Testing Guide

`apps/api/src/app.test.ts`, `apps/api/src/env.test.ts`, `apps/web/src/api.test.ts` cover each line; `pnpm e2e` covers the unchanged flow.

## Risks

none (no migration, no data leaves the system; error bodies carry no internals)

## Not doing

- A check that only `env.ts` reads `process.env` (a gate change; proposed in the report).
- CORS, SIGTERM handling, health check against the database: wait for the first deploy.

## Report

- `ApiError` in `packages/schema`; `onError`, `notFound`, `secureHeaders`, `bodyLimit` (100 KB) in `app.ts`; `readBody` returns `ApiError` with `issues` as `{ path, message }`.
- `src/env.ts` reads `API_PORT` and `DATABASE_URL` with zod; `server.ts` uses it.
- `apps/web/src/api.ts` throws `ApiFailure` with the status and the parsed `ApiError` (or `null` when the body is not one).
- `pnpm check` exit 0, `pnpm e2e` exit 0.
- Not verified: starting the real server with a bad `API_PORT` (covered by `env.test.ts` only); the UI does not yet show the error code to the person.
- Gate changes found in the same review: `docs/proposals/gate-changes-2026-12.md`.
