#!/usr/bin/env node
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

const FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
const NOT_REGISTRY = /^(npm:|git|github:|gitlab:|bitbucket:|https?:|file:|link:|portal:|catalog:|jsr:)|\//;

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

function workspaces(root) {
  const out = execSync("pnpm ls -r --depth -1 --json", {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(out).map((p) => relative(root, p.path).replaceAll("\\", "/") || ".");
}

const allowed = (name, allow) =>
  allow.some((rule) => (rule.endsWith("/*") ? name.startsWith(rule.slice(0, -1)) : rule === name));

const same = (a, b) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

export function checkStack(root) {
  const stack = readJson(join(root, "stack.json"));
  const errors = [];
  const dirs = workspaces(root);
  const local = new Set(dirs.map((d) => readJson(join(root, d, "package.json")).name).filter(Boolean));

  for (const dir of dirs) {
    const manifest = dir === "." ? "package.json" : `${dir}/package.json`;
    const rules = stack.workspaces[dir];
    if (!rules) {
      errors.push(`${manifest}: workspace "${dir}" is not in stack.json. A person adds new workspaces.`);
      continue;
    }
    const pkg = readJson(join(root, manifest));

    for (const field of FIELDS) {
      for (const [name, spec] of Object.entries(pkg[field] ?? {})) {
        const use = stack.instead[name];
        if (!allowed(name, rules.allow))
          errors.push(
            use
              ? `${manifest}: "${name}" is not used in this repo. Use ${use}.`
              : `${manifest}: "${name}" is not in stack.json for ${dir}. A person decides on new packages and adds them there.`,
          );
        else if (String(spec).startsWith("workspace:") ? !local.has(name) : NOT_REGISTRY.test(String(spec)))
          errors.push(`${manifest}: "${name}" must come from the registry under its own name, not "${spec}".`);
      }
    }
    for (const field of ["bundledDependencies", "bundleDependencies"])
      if (pkg[field]) errors.push(`${manifest}: ${field} is not allowed; it ships packages stack-check cannot see.`);
    if (!same(pkg.scripts, rules.scripts))
      errors.push(
        `${manifest}: scripts differ from stack.json. The scripts define the checks, so a person changes them there.`,
      );
    if (pkg.pnpm || pkg.resolutions || pkg.overrides)
      errors.push(`${manifest}: overrides, resolutions and pnpm settings are not allowed here. Ask a person.`);
  }

  const yaml = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8");
  if (/^(packageExtensions|patchedDependencies|catalogs?):/m.test(yaml))
    errors.push("pnpm-workspace.yaml: patches and catalogs are not allowed. Ask a person.");
  const wanted = Object.fromEntries(Object.entries(stack.overrides ?? {}).map(([k, v]) => [k, v.version]));
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  if (!same(sorted(pnpmOverrides(root)), sorted(wanted)))
    errors.push(
      'pnpm-workspace.yaml: "overrides" must be exactly the "overrides" in stack.json (name: version). A person adds one there, with its reason.',
    );

  return errors;
}

function pnpmOverrides(root) {
  const out = execSync("pnpm config get overrides --json", {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(out || "null") ?? {};
}

if (process.argv[1]?.endsWith("stack-check.mjs")) {
  const errors = checkStack(process.cwd());
  for (const e of errors) console.error(e);
  if (errors.length) {
    console.error(`\nstack-check: ${errors.length} problem(s).`);
    process.exit(1);
  }
}
