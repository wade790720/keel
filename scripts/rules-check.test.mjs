import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { codeownersPatterns } from "./gates.mjs";
import { checkRules, destructiveSql } from "./rules-check.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));
const owners = codeownersPatterns()
  .map((p) => `${p} @someone`)
  .join("\n");

function fixture(files = {}, stack = {}) {
  const root = mkdtempSync(join(tmpdir(), "rules-"));
  const all = {
    "stack.json": JSON.stringify({ skills: [], ...stack }),
    "tsconfig.base.json": JSON.stringify({ compilerOptions: { strict: true, noImplicitAny: true } }),
    ".github/CODEOWNERS": owners,
    "apps/api/tsconfig.json": JSON.stringify({
      extends: "../../tsconfig.base.json",
      compilerOptions: { types: ["node"] },
      include: ["src"],
    }),
    "apps/api/src/app.ts": "export const ok = 1;\n",
    ...files,
  };
  for (const [p, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  return root;
}
const errorsFor = (files, stack, opts) => checkRules(fixture(files, stack), { env: {}, ...opts }).join("\n");

test("this repo follows its own rules", () => {
  assert.deepEqual(checkRules(repo, { env: {} }), []);
});

test("the baseline fixture passes", () => {
  assert.equal(errorsFor({}), "");
});

test("nested Biome configs are refused", () => {
  assert.match(errorsFor({ "apps/web/biome.json": "{}" }), /nested Biome config/);
});

test("a package tsconfig cannot loosen a setting or leave code out of tsc", () => {
  const tsconfig = (extra) => JSON.stringify({ extends: "../../tsconfig.base.json", include: ["src"], ...extra });
  const cases = [
    [{ compilerOptions: { noImplicitAny: false } }, /compilerOptions "noImplicitAny" is not allowed/],
    [{ compilerOptions: { strict: false } }, /compilerOptions "strict" is not allowed/],
    [{ exclude: ["src/loose.ts"] }, /"exclude" is not allowed/],
    [{ files: ["src/app.ts"] }, /"files" is not allowed/],
    [{ include: ["src/**/*.ts"] }, /uses a wildcard/],
    [{ extends: "./loose.json" }, /must extend/],
  ];
  for (const [extra, message] of cases)
    assert.match(errorsFor({ "apps/api/tsconfig.json": tsconfig(extra) }), message, JSON.stringify(extra));
  assert.match(
    errorsFor({ "apps/api/tools/raw.ts": "export const a = 1;" }),
    /apps\/api\/tools\/raw\.ts: not in apps\/api\/tsconfig\.json "include"/,
  );
  assert.match(
    errorsFor({ "apps/admin/src/x.ts": "export const a = 1;" }, { workspaces: { "apps/admin": {} } }),
    /apps\/admin: has code but no tsconfig\.json/,
  );
});

test("destructive migrations are refused unless a person listed them by path", () => {
  for (const sql of ['DROP TABLE "items";', 'TRUNCATE TABLE "items";', 'ALTER TABLE "items" DROP COLUMN "title";'])
    assert.match(errorsFor({ "apps/api/migrations/0001_x.sql": sql }), /Migrations only add/, sql);
  assert.match(errorsFor({ "apps/admin/migrations/0001_x.sql": 'DROP TABLE "old";' }), /Migrations only add/);
  const listed = { destructiveMigrations: ["apps/api/migrations/0001_x.sql"] };
  assert.equal(errorsFor({ "apps/api/migrations/0001_x.sql": 'DROP TABLE "old";' }, listed), "");
});

test("the migration check reads statements, not words", () => {
  const destructive = [
    'ALTER TABLE "items" DROP "title";',
    'ALTER TABLE "items" DROP COLUMN "title";',
    "DROP/**/TABLE items;",
    'ALTER TABLE "items" RENAME "title" TO "name";',
    'ALTER TABLE "items" RENAME TO "things";',
    'UPDATE "items" SET "title" = \'\';',
    "DELETE FROM items;",
    "TRUNCATE items;",
    "DROP SEQUENCE items_id_seq CASCADE;",
    "DROP EXTENSION pgcrypto;",
    'ALTER TABLE "items" ALTER COLUMN "title" SET DATA TYPE integer;',
    'ALTER TABLE "items" DROP CONSTRAINT "items_title_unique";',
    'CREATE TABLE "a" ("x" text);--> statement-breakpoint\nDROP TABLE "b";',
  ];
  const additive = [
    'CREATE TABLE "items" ("id" serial PRIMARY KEY, "title" text NOT NULL);',
    '-- we never drop table rows here\nALTER TABLE "items" ADD COLUMN "x" text;',
    'ALTER TABLE "items" ADD COLUMN "truncate" boolean DEFAULT false;',
    'ALTER TABLE "items" ADD COLUMN "hint" text DEFAULT \'delete from list\';',
    'ALTER TABLE "items" ALTER COLUMN "title" DROP NOT NULL;',
    'ALTER TABLE "items" ALTER COLUMN "title" DROP DEFAULT;',
    'CREATE INDEX "drop_idx" ON "items" ("title");',
    "CREATE FUNCTION f() RETURNS void AS $$ DELETE FROM x; $$ LANGUAGE sql;",
  ];
  for (const sql of destructive) assert.ok(destructiveSql(sql), sql);
  for (const sql of additive) assert.equal(destructiveSql(sql), null, sql);
});

function migrationRepo() {
  const journal = (tags) => JSON.stringify({ entries: tags.map((tag, idx) => ({ idx, tag })) });
  const root = fixture({
    "apps/api/migrations/0000_init.sql": 'CREATE TABLE "items" ();',
    "apps/api/migrations/meta/_journal.json": journal(["0000_init"]),
  });
  const git = (args) => execSync(`git -c user.email=t@t -c user.name=t ${args}`, { cwd: root, stdio: "ignore" });
  git("init -q -b main");
  git("add -A");
  git("commit -qm base");
  const generate = (tag, tags) => {
    writeFileSync(join(root, `apps/api/migrations/${tag}.sql`), `CREATE TABLE "${tag}" ();`);
    writeFileSync(join(root, "apps/api/migrations/meta/_journal.json"), journal(tags));
  };
  return { root, git, generate, journal };
}
const migrationErrors = (root, base) => checkRules(root, { env: {}, base }).join("\n");

test("a migration made by db:generate passes: a new .sql file and one appended journal entry", () => {
  const { root, generate } = migrationRepo();
  generate("0001_next", ["0000_init", "0001_next"]);
  assert.equal(migrationErrors(root, "main"), "");
});

test("editing, deleting, or unlisting a migration that exists where the branch started is refused", () => {
  const { root, journal } = migrationRepo();
  writeFileSync(join(root, "apps/api/migrations/0000_init.sql"), 'CREATE TABLE "items" ("owner" text);');
  assert.match(migrationErrors(root, "main"), /0000_init\.sql: changes a migration that already exists/);
  assert.match(migrationErrors(root, undefined), /0000_init\.sql: changes a migration/);

  const again = migrationRepo();
  writeFileSync(join(again.root, "apps/api/migrations/meta/_journal.json"), journal([]));
  assert.match(migrationErrors(again.root, "main"), /_journal\.json: an existing entry changed or was removed/);
});

test("a branch behind main does not answer for migrations others landed after it started", () => {
  const { root, git, generate } = migrationRepo();
  git("checkout -q -b feature");
  git("checkout -q main");
  generate("0001_colleague", ["0000_init", "0001_colleague"]);
  git("add -A");
  git("commit -qm colleague");
  git("checkout -q feature");
  assert.equal(migrationErrors(root, "main"), "");
});

test("a base that is not a commit here, as on a first push, does not crash the check", () => {
  const { root } = migrationRepo();
  assert.equal(migrationErrors(root, "0000000000000000000000000000000000000000"), "");
  assert.equal(migrationErrors(root, "no-such-ref"), "");
});

test("code problems are reported as path:line, in every app and package", () => {
  const errors = errorsFor({
    "apps/worker/src/x.ts": 'export const a = 1;\nimport pg from "pg";',
    "packages/ui/src/x.ts": "export const a = 1;\n\nwindow.fetch(a);",
  });
  assert.match(errors, /apps\/worker\/src\/x\.ts:2: database driver opened outside/);
  assert.match(errors, /packages\/ui\/src\/x\.ts:3: network call outside/);
});

test("inline scripts in a page are checked like any other code", () => {
  const page =
    '<!doctype html>\n<script type="module" src="/src/main.tsx"></script>\n<script>\n  fetch("/x");\n</script>';
  assert.match(errorsFor({ "apps/web/index.html": page }), /apps\/web\/index\.html:4: network call outside/);
});

test("CODEOWNERS must cover every gate, and in CI must name real owners", () => {
  assert.match(errorsFor({ ".github/CODEOWNERS": "/.github/ @someone" }), /gate "\/stack\.json" .* has no owner/);
  assert.match(
    checkRules(fixture({ ".github/CODEOWNERS": owners.replaceAll("@someone", "@owner") }), {
      env: { CI: "true" },
    }).join(),
    /replace the @owner placeholder/,
  );
});

test("a required skill that is missing is refused", () => {
  assert.match(errorsFor({}, { skills: ["better-ui"] }), /better-ui\/SKILL\.md is missing/);
});
