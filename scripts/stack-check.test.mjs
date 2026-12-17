import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkStack } from "./stack-check.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));

function fixture(packages, workspaceYaml = 'packages:\n  - "apps/*"\n') {
  const root = mkdtempSync(join(tmpdir(), "stack-"));
  writeFileSync(join(root, "pnpm-workspace.yaml"), workspaceYaml);
  writeFileSync(
    join(root, "stack.json"),
    JSON.stringify({
      workspaces: {
        ".": { allow: [], scripts: {} },
        "apps/web": { allow: ["react", "@radix-ui/*"], scripts: {} },
      },
      instead: { axios: "fetch", express: "hono" },
    }),
  );
  writeFileSync(join(root, "package.json"), "{}");
  for (const [dir, pkg] of Object.entries(packages)) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "package.json"), JSON.stringify(pkg));
  }
  return root;
}
const web = (pkg) => fixture({ "apps/web": { name: "web", ...pkg } });

test("this repo follows its own stack.json", () => {
  assert.deepEqual(checkStack(repo), []);
});

test("an allowed package, and one under an allowed scope, pass", () => {
  assert.deepEqual(checkStack(web({ dependencies: { react: "^19", "@radix-ui/react-dialog": "^1" } })), []);
});

test("a known alternative names the tool to use instead", () => {
  assert.deepEqual(checkStack(web({ dependencies: { axios: "1" } })), [
    'apps/web/package.json: "axios" is not used in this repo. Use fetch.',
  ]);
});

test("an unknown package, in any dependency field, is refused", () => {
  assert.match(checkStack(web({ devDependencies: { "left-pad": "1" } }))[0], /"left-pad" is not in stack.json/);
});

test("an allowed name hiding another package, or a non-registry source, is refused", () => {
  for (const spec of [
    "npm:express@^4",
    "github:someone/anything",
    "git+https://x/y.git",
    "file:../x",
    "https://x/y.tgz",
  ]) {
    assert.match(checkStack(web({ dependencies: { react: spec } }))[0] ?? "", /must come from the registry/, spec);
  }
});

test("a workspace stack.json does not list is refused, however pnpm-workspace.yaml names it", () => {
  for (const yaml of ['packages:\n  - "apps/*"\n', 'packages:\n  - "libs/evil"\n', 'packages:\n  - "libs/**"\n']) {
    const dir = yaml.includes("apps") ? "apps/admin" : "libs/evil";
    const root = fixture({ [dir]: { name: "x", dependencies: { express: "^5" } } }, yaml);
    assert.match(checkStack(root).join("\n"), new RegExp(`workspace "${dir}" is not in stack.json`), yaml);
  }
});

test("overrides, bundled packages and changed scripts are refused", () => {
  assert.match(checkStack(web({ pnpm: { overrides: { react: "npm:preact" } } }))[0], /overrides/);
  assert.match(checkStack(web({ bundledDependencies: ["lodash"] }))[0], /bundledDependencies/);
  assert.match(checkStack(web({ scripts: { test: "true" } }))[0], /scripts differ/);
  const root = fixture({ "apps/web": { name: "web" } }, 'packages:\n  - "apps/*"\noverrides:\n  react: npm:preact\n');
  assert.match(checkStack(root).join("\n"), /pnpm-workspace.yaml: "overrides" must be exactly/);
});

test("no package is both allowed and listed as an alternative", () => {
  const stack = JSON.parse(readFileSync(join(repo, "stack.json"), "utf8"));
  const allowedAnywhere = Object.values(stack.workspaces).flatMap((w) => w.allow);
  assert.deepEqual(
    Object.keys(stack.instead).filter((name) => allowedAnywhere.includes(name)),
    [],
  );
});

test("an override passes only when a person listed the same one in stack.json", () => {
  const yaml = 'packages:\n  - "apps/*"\noverrides:\n  "a>esbuild": ^0.25.0\n';
  const root = fixture({ "apps/web": { name: "web" } }, yaml);
  assert.match(checkStack(root).join("\n"), /"overrides" must be exactly/);
  const stack = JSON.parse(readFileSync(join(root, "stack.json"), "utf8"));
  stack.overrides = { "a>esbuild": { version: "^0.25.0", reason: "advisory" } };
  writeFileSync(join(root, "stack.json"), JSON.stringify(stack));
  assert.deepEqual(checkStack(root), []);
  stack.overrides = {};
  writeFileSync(join(root, "stack.json"), JSON.stringify(stack));
  writeFileSync(join(root, "pnpm-workspace.yaml"), 'packages:\n  - "apps/*"\n');
  assert.deepEqual(checkStack(root), []);
  for (const form of [
    "overrides: {a>esbuild: ^0.25.0}\n",
    "overrides: {\n  a>esbuild: ^0.25.0\n}\n",
    "overrides: # pinned\n  a>esbuild: ^0.25.0\n",
    "v: &v ^0.25.0\noverrides:\n  a>esbuild: *v\n",
  ]) {
    writeFileSync(join(root, "pnpm-workspace.yaml"), `packages:\n  - "apps/*"\n${form}`);
    assert.match(checkStack(root).join("\n"), /"overrides" must be exactly/, form);
  }
});
