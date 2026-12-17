import assert from "node:assert/strict";
import { test } from "node:test";
import { codeProblems } from "./code-rules.mjs";

const SCHEMA = 'import { Item, ItemList } from "@starter/schema";\n';
const problems = (rel, code) =>
  codeProblems(rel, code, { localPackages: ["@starter/schema"] })
    .map((p) => p.msg)
    .join("\n");

const refused = {
  "network call outside": [
    ["apps/web/src/x.ts", 'window.fetch("/x");'],
    ["apps/web/src/x.ts", 'window["fetch"]("/x");'],
    ["apps/web/src/x.ts", 'globalThis[`fetch`]("/x");'],
    ["apps/web/src/x.ts", 'const { fetch: get } = globalThis; get("/x");'],
    ["apps/web/src/x.ts", "new XMLHttpRequest();"],
    ["apps/web/src/x.ts", 'new window.WebSocket("ws://x");'],
    ["apps/web/src/x.ts", 'navigator.sendBeacon("/x");'],
    ["apps/admin/src/x.ts", 'fetch("/x");'],
  ],
  "global looked up by a computed name": [["apps/web/src/x.ts", 'const name = "fe" + "tch"; globalThis[name]("/x");']],
  "body read outside": [
    ["apps/api/src/evil.ts", "await c.req.json<{ title: string }>();"],
    ["apps/api/src/evil.ts", "await c.req.raw.json();"],
    ["apps/api/src/evil.ts", "const { req } = c; await req.json();"],
    ["apps/api/src/evil.ts", 'await c.req["json"]();'],
    ["apps/api/src/evil.ts", "await c.req\n  .json();"],
    ["apps/api/src/evil.ts", "await c.req.parseBody();"],
    ["apps/web/src/x.ts", "const d = await res.text();"],
  ],
  "response body not passed straight to a schema": [
    ["apps/web/src/api.ts", `${SCHEMA}export const f = async () => (await fetch("/x")).json();`],
    ["apps/web/src/api.ts", `${SCHEMA}export const f = (res: Response) => res.json() as Promise<Item[]>;`],
    ["apps/web/src/api.ts", `${SCHEMA}export const f = async (res: Response) => (await res.json()) as Item;`],
    ["apps/web/src/api.ts", `${SCHEMA}export const f = async (res: Response) => JSON.parse(await res.text()) as Item;`],
    [
      "apps/web/src/api.ts",
      "const any = { parse: (x: unknown) => x };\nexport const f = async (r: Response) => any.parse(await r.json());",
    ],
    ["apps/web/src/api/items.ts", `${SCHEMA}const data = await (await fetch(url)).json();`],
  ],
  "database driver opened outside": [
    ["apps/api/src/x.ts", 'import "pg/lib/client.js";'],
    ["apps/api/src/x.ts", 'import pg from\n  "pg";'],
    ["apps/api/src/x.ts", "const m = await import(`pg`);"],
    ["apps/api/src/x.ts", 'const pg = createRequire(import.meta.url)("pg");'],
    ["apps/api/src/x.ts", 'export { Pool } from "pg";'],
    ["apps/worker/src/x.ts", 'import { PGlite } from "@electric-sql/pglite";'],
  ],
  "import of a computed name": [["apps/api/src/x.ts", 'const m = await import("p" + "g");']],
  "reaches into another package": [
    ["apps/web/src/x.ts", "const m = await import(`../../api/src/app`);"],
    ["apps/web/src/x.ts", 'export * from "../../api/src/db/tables";'],
  ],
  "skipped, focused or expected-to-fail test": [
    ["apps/api/src/a.test.ts", 'it.concurrent.skip("x", () => {});'],
    ["apps/api/src/a.test.ts", 'it["skip"]("x", () => {});'],
    ["apps/api/src/a.test.ts", 'const t = it; t.skip("x", () => {});'],
    ["apps/api/src/a.test.ts", 'const { skip } = it; skip("x", () => {});'],
    ["apps/api/src/a.test.ts", 'test("x", { skip: true }, () => {});'],
    ["apps/api/src/a.test.ts", 'it("x", (ctx) => { ctx.skip(); });'],
    ["apps/api/src/a.test.ts", 'describe.skipIf(true)("x", () => {});'],
    ["apps/api/src/a.test.ts", 'xit("x", () => {});'],
    ["apps/web/e2e/broken.spec.ts", 'test("x", () => { test.fail(); });'],
  ],
  "suppression comment": [
    ["apps/api/src/x.ts", "// biome-ignore lint/suspicious/noExplicitAny: x\nexport const a = 1;"],
    ["apps/api/src/x.ts", "/* @ts-expect-error */ export const a = 1;"],
    ["apps/api/src/x.ts", "// oxlint-disable-next-line\nexport const a = 1;"],
  ],
};

const allowed = [
  ["apps/web/src/x.test.ts", "// body is read with res.json() in api.ts\nexport const a = 1;"],
  ["apps/api/src/x.test.ts", "const body = await c.req.json();"],
  ["apps/api/src/app.test.ts", "const body = await res.json();"],
  ["apps/web/src/x.ts", "map.fit();"],
  ["apps/web/src/x.ts", "// do not call window.fetch or XMLHttpRequest here\nexport const a = 1;"],
  ["apps/web/src/x.ts", 'export const rule = "@ts-ignore is banned";'],
  ["apps/api/src/x.ts", "// the caller must require (some) auth\nexport const a = 1;"],
  ["apps/web/src/x.ts", 'export const label = "sendBeacon";'],
  ["apps/api/src/x.test.ts", 'import assert from "node:assert"; assert.fail("unreachable");'],
  ["apps/api/src/app.ts", 'app.get("/x", (c) => c.json({ ok: true }));'],
  ["apps/api/src/http.ts", "const parsed = schema.safeParse(await c.req.json());"],
  ["apps/api/src/db/client.ts", 'import pg from "pg";'],
  ["apps/api/src/db/postgres.test.ts", 'import { PGlite } from "@electric-sql/pglite";'],
  ["apps/web/src/api.ts", `${SCHEMA}export const f = async (res: Response) => ItemList.parse(await res.json());`],
  ["apps/web/src/api/items.ts", `${SCHEMA}export const f = async () => Item.parse(await (await fetch("/x")).json());`],
  [
    "apps/web/src/api.ts",
    `${SCHEMA}export const f = async (r: Response) => Item.safeParse(JSON.parse(await r.text()));`,
  ],
  ["apps/web/src/x.ts", 'import { api } from "./api"; import type { T } from "../src/t";'],
  ["apps/web/src/x.tsx", "export const A = () => <p>還沒有項目。</p>;"],
];

for (const [msg, cases] of Object.entries(refused))
  test(`refused: ${msg}`, () => {
    for (const [rel, code] of cases) assert.match(problems(rel, code), new RegExp(msg), `${rel}: ${code}`);
  });

test("allowed: code that only mentions a rule, and the files each rule names", () => {
  for (const [rel, code] of allowed) assert.equal(problems(rel, code), "", `${rel}: ${code}`);
});

test("a problem is reported at its own line, after text in any script", () => {
  const [p] = codeProblems("apps/web/src/x.tsx", "// 中文說明\nconst a = 1;\nwindow.fetch(a);", { localPackages: [] });
  assert.equal("// 中文說明\nconst a = 1;\nwindow.fetch(a);".slice(0, p.offset).split("\n").length, 3);
});
