# 0003: The README shows CI status and the stack's versions at a glance

## Why

A person opening the repo sees whether main is green and which versions of the runtime and main libraries it is on, without reading the package files. PRODUCT.md is still empty; this serves the people building on keel.

## Scope

`README.md` only.

## Expected Result

- [ ] The README starts with a CI badge that shows the result of `ci.yml` on main and links to its runs.
- [ ] It shows badges for node, the package manager, TypeScript, React, Hono and drizzle-orm, each read from the `package.json` that declares it, so a version bump changes the badge without editing the README.

## Testing Guide

Open each badge URL; the image title names the live value (checked on 2026-12-17: `ci - passing`, `node: >=22`, `pnpm@12.29.0`, `typescript: ^7.0.2`, `react: ^19.3.1`, `hono: ^5.0.3`, `drizzle-orm: ^0.45.4`).

## Risks

none. The badges read only public files of this public repo.

## Not doing

Static badges (they go stale), coverage or license badges (no coverage report, the repo is UNLICENSED).

## Report

Seven badges added; each URL fetched and its value checked. Not verified: how they render on GitHub until the PR is open.
