# keel

[![ci](https://github.com/wade790720/keel/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/wade790720/keel/actions/workflows/ci.yml)
[![node](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fwade790720%2Fkeel%2Fmain%2Fpackage.json&query=%24.engines.node&label=node)](package.json)
[![package manager](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fwade790720%2Fkeel%2Fmain%2Fpackage.json&query=%24.packageManager&label=package%20manager)](package.json)
[![typescript](https://img.shields.io/github/package-json/dependency-version/wade790720/keel/dev/typescript?filename=apps%2Fapi%2Fpackage.json)](apps/api/package.json)
[![react](https://img.shields.io/github/package-json/dependency-version/wade790720/keel/react?filename=apps%2Fweb%2Fpackage.json)](apps/web/package.json)
[![hono](https://img.shields.io/github/package-json/dependency-version/wade790720/keel/hono?filename=apps%2Fapi%2Fpackage.json)](apps/api/package.json)
[![drizzle-orm](https://img.shields.io/github/package-json/dependency-version/wade790720/keel/drizzle-orm?filename=apps%2Fapi%2Fpackage.json)](apps/api/package.json)

A starter for web products and client sites built mostly by AI agents, with its rules enforced as failing checks.

keel is the first commit of a new project: a pnpm workspace with a React web app, a Hono API, a shared Zod contract and Postgres through Drizzle, already wired to lint, type-check, test, build and run end-to-end in CI. Copy it, run `pnpm install` and `pnpm check`, and start writing the product the same day.

What keel adds over a plain starter is that its rules are not advice. Each rule is a check that fails `pnpm check` and CI, so an agent or a person who breaks one finds out at once. The rules cover which packages a workspace may use, which file may call the network or open the database, how migrations may change, and which tests may be skipped. The files that hold these rules are gates. Agents cannot change them, and a person reviews every change to them.

The project's own verification and rules are not in keel. They grow from the project with pstack, as [Usage](#usage) describes.

## Table of Contents

- [Background](#background)
- [Install](#install)
  - [Dependencies](#dependencies)
- [Usage](#usage)
- [Stack](#stack)
- [Checks and gates](#checks-and-gates)
- [On GitHub](#on-github)
- [Not in keel yet](#not-in-keel-yet)
- [Contributing](#contributing)
- [License](#license)

## Background

When agents write most of the code and many people work in parallel, rules that live only in documents drift. Each agent reads them differently, and nobody notices until a review. keel turns each rule into a check that fails, so every agent and every person gets the same result.

keel stays small on purpose, in the spirit of Create React App: one stack, one app of each kind, and a table in `AGENTS.md` that says how the project grows (a new screen, a table, a background job, a second app) without losing those checks.

## Install

Copy this folder, rename it, and install:

```sh
pnpm install
pnpm check
pnpm e2e
```

On a fresh copy, `pnpm check` and `pnpm e2e` both exit 0.

### Dependencies

- [Node.js](https://nodejs.org/) 22 or later.
- [pnpm](https://pnpm.io/) 12, the version in `packageManager` in `package.json`.
- [Claude Code](https://claude.com/claude-code) with the [pstack](https://github.com/michael-denyer/pstack-claude) plugin, which `.claude/settings.json` enables for this project.
- No database server. Local dev and tests use PGlite. Set `DATABASE_URL` in `.env` to a `postgres://` URL to use a real server (see `.env.example`).

## Usage

The everyday commands:

```sh
pnpm dev                          # api on :3310 and web on :5310
pnpm check                        # lint, stack-check, rules-check, typecheck, tests, build
pnpm e2e                          # user flows in a real browser, on :3390 and :5390
pnpm --filter api db:generate     # a new migration from apps/api/src/db/tables.ts
```

Starting a project from keel:

1. A person writes `PRODUCT.md`, including its high-risk areas (money, permissions, deleting data, sending data out, retries), and puts real handles in `.github/CODEOWNERS`, with an owner line for the code of each high-risk area.
2. A person runs `/pstack:setup-pstack` in Claude Code.
3. An agent runs `/pstack:architect` for the first version of the structure; a person reads it before work starts.
4. Once the first real screen runs, an agent runs `/pstack:create-verification-skill`.
5. Once code in a high-risk area of `PRODUCT.md` exists, an agent runs `/pstack:create-formal-verification-skill`, and a person adds its check to CI, since CI is a gate.
6. Each time a person corrects an agent, `/pstack:correct` adds a row to the rules table at the end of `AGENTS.md`.

`AGENTS.md` holds the rest: the structure, how to add each kind of thing, what done means, and every rule with the check that enforces it.

## Stack

| Layer    | Choice                                                                         |
| -------- | ------------------------------------------------------------------------------ |
| Repo     | pnpm workspaces: `apps/web`, `apps/api`, `packages/schema`                     |
| Contract | Zod in `packages/schema`, parsed at both ends                                  |
| Frontend | React, TypeScript strict, Vite, TanStack Query                                 |
| Backend  | TypeScript, Hono on Node                                                       |
| Database | Postgres through Drizzle; PGlite (Postgres in process) for tests and local dev |
| Checks   | Biome, `tsc`, Vitest, fast-check, Playwright, `pnpm audit`, gitleaks           |
| Skills   | 11 UI and React skills in `.claude/skills`, pinned in `skills-lock.json`       |
| Upkeep   | Dependabot: weekly grouped updates for packages and CI actions                 |

## Checks and gates

- `scripts/stack-check.mjs`: each workspace depends only on the packages `stack.json` allows it, its `package.json` scripts are the ones `stack.json` fixes, and package overrides match the list a person wrote in `stack.json` with a reason.
- `scripts/rules-check.mjs`: reads the syntax tree of every app and package. It refuses suppression comments, skipped or focused tests, network calls outside `src/api.ts` or `src/api/`, request bodies read outside `src/http.ts`, database drivers opened outside `src/db/client.ts`, responses not parsed by the shared schema, loosened `tsconfig.json` files, and migrations that remove or edit data unless a person listed them.
- `scripts/gates.mjs` lists the gates: CI, the Claude Code and Cursor settings, `scripts/`, `stack.json`, the workspace and Node settings, `AGENTS.md`, `CLAUDE.md`, and the Biome, TypeScript, Vite, Vitest and Playwright configs. `.github/CODEOWNERS` is generated from it.
- `scripts/guard.mjs` runs as Claude Code hooks. Before each step, it blocks writes to gates, discarded work, force or chained pushes, skipped hooks, process kills by name, and recursive deletes of broad folders. After each step and at the end of each turn, it compares every gate with the snapshot taken when the session started. Executors that run no hooks, such as Cursor, are covered by CI and CODEOWNERS.

## On GitHub

Turn on branch protection for `main` with the `check` job (from the `ci` workflow) required, CODEOWNERS review required, and the merge queue (the workflow already runs on `merge_group`).

## Not in keel yet

Deployment, feature flags, error tracking and tracing, performance budgets, and auth. Add each when the first project needs it, then move what proved general back into keel.

## Contributing

Ask questions and propose changes in this repository's issues. Pull requests are welcome, from people and from agents.

Every contribution follows `AGENTS.md`:

- Work from a ticket in the format of `docs/tickets/TEMPLATE.md`, one ticket per branch and per pull request.
- `pnpm check` exits 0, and `pnpm e2e` exits 0 when the change touches a screen or an API route.
- A change to a gate is proposed in the pull request description, and a person listed in `.github/CODEOWNERS` makes it.

## License

UNLICENSED © the project owner. keel is private (`"private": true` in `package.json`); a project copied from keel replaces "the project owner" with its owner, and sets a license of its own when it chooses one.

The skills in `.claude/skills` keep their own MIT licenses: `LICENSE-jakubkrehel-skills` for the nine from `jakubkrehel/skills`, and the `license` field in each `SKILL.md` for the two from `vercel-labs/agent-skills`.
