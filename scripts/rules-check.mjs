#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { codeProblems } from "./code-rules.mjs";
import { codeownersPatterns } from "./gates.mjs";

const SKIP_DIRS = new Set(["node_modules", "dist", ".data", "test-results", "playwright-report", ".git"]);
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const posixRel = (root, p) => relative(root, p).split(sep).join("/");

const lineOf = (text, offset) => text.slice(0, offset).split("\n").length;

const localPackages = (root, stack) =>
  Object.keys(stack.workspaces ?? {})
    .filter((dir) => dir !== "." && existsSync(join(root, dir, "package.json")))
    .map((dir) => JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8")).name);

export function checkRules(root, { env = process.env, base } = {}) {
  const stack = JSON.parse(readFileSync(join(root, "stack.json"), "utf8"));
  const errors = [];
  const packages = localPackages(root, stack);
  const files = [...walk(join(root, "apps")), ...walk(join(root, "packages"))];

  const relFiles = files.map((f) => posixRel(root, f));
  for (const dir of Object.keys(stack.workspaces ?? {}))
    if (
      dir !== "." &&
      relFiles.some((f) => f.startsWith(`${dir}/`) && CODE.test(f)) &&
      !existsSync(join(root, dir, "tsconfig.json"))
    )
      errors.push(`${dir}: has code but no tsconfig.json, so tsc never checks it. Copy one from another package.`);
  for (const file of files) {
    const rel = posixRel(root, file);

    if (/(^|\/)biome\.jsonc?$/.test(rel))
      errors.push(`${rel}: nested Biome config. Rules live in the root biome.json.`);
    if (/(^|\/)tsconfig[^/]*\.json$/.test(rel)) errors.push(...checkTsconfig(root, rel, relFiles));
    if (/\.(html|svg)$/.test(rel)) {
      const page = readFileSync(file, "utf8");
      for (const m of page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
        if (!m[1].trim()) continue;
        const start = m.index + m[0].indexOf(">") + 1;
        for (const { offset, msg } of codeProblems(`${rel}.js`, m[1], { localPackages: packages }))
          errors.push(`${rel}:${lineOf(page, start + offset)}: ${msg}`);
      }
      continue;
    }
    if (!CODE.test(rel)) continue;

    const text = readFileSync(file, "utf8");
    for (const { offset, msg } of codeProblems(rel, text, { localPackages: packages }))
      errors.push(`${rel}:${lineOf(text, offset)}: ${msg}`);
  }

  errors.push(...checkMigrations(root, stack, base ?? env.CHECK_BASE));
  errors.push(...checkCodeowners(root, env));
  for (const skill of stack.skills ?? [])
    if (!existsSync(join(root, ".claude", "skills", skill, "SKILL.md")))
      errors.push(`.claude/skills/${skill}/SKILL.md is missing. Restore it with the skills CLI from skills-lock.json.`);
  return errors;
}

const TSCONFIG_KEYS = new Set(["extends", "compilerOptions", "include"]);
const TSCONFIG_OPTIONS = new Set(["types", "jsx", "lib"]);

function checkTsconfig(root, rel, files) {
  const config = JSON.parse(readFileSync(join(root, rel), "utf8"));
  const errors = [];
  if (config.extends !== "../../tsconfig.base.json")
    errors.push(`${rel}: must extend "../../tsconfig.base.json", so every package gets the same strict settings.`);
  for (const key of Object.keys(config))
    if (!TSCONFIG_KEYS.has(key)) errors.push(`${rel}: "${key}" is not allowed. List folders in "include" instead.`);
  for (const key of Object.keys(config.compilerOptions ?? {}))
    if (!TSCONFIG_OPTIONS.has(key))
      errors.push(
        `${rel}: compilerOptions "${key}" is not allowed here; only types, jsx and lib. A person changes tsconfig.base.json.`,
      );
  const dir = posix.dirname(rel);
  const include = config.include ?? [];
  for (const entry of include)
    if (/[*?]/.test(entry)) errors.push(`${rel}: include "${entry}" uses a wildcard. Name folders and files.`);
  for (const file of files)
    if (file.startsWith(`${dir}/`) && CODE.test(file)) {
      const own = file.slice(dir.length + 1);
      if (!include.some((e) => own === e || own.startsWith(`${e.replace(/\/$/, "")}/`)))
        errors.push(`${file}: not in ${rel} "include", so tsc never checks it. Move it into an included folder.`);
    }
  return errors;
}

const blankCommentsAndLiterals = (sql) =>
  sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, "''")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, "x");

export function destructiveSql(sql) {
  for (const raw of blankCommentsAndLiterals(sql).split(";")) {
    const st = raw.replace(/\s+/g, " ").trim().toUpperCase();
    if (/^(DROP|TRUNCATE|DELETE|UPDATE|MERGE)\b/.test(st)) return st.split(" ")[0];
    if (/^ALTER\b/.test(st)) {
      if (/\bDROP\b(?! (DEFAULT|NOT NULL)\b)/.test(st)) return "ALTER ... DROP";
      if (/\bRENAME\b/.test(st)) return "ALTER ... RENAME";
      if (/\bALTER (COLUMN )?X (SET DATA )?TYPE\b/.test(st)) return "ALTER COLUMN ... TYPE";
    }
  }
  return null;
}

const migrationDirs = (root) =>
  existsSync(join(root, "apps"))
    ? readdirSync(join(root, "apps"))
        .map((app) => `apps/${app}/migrations`)
        .filter((dir) => existsSync(join(root, dir)))
    : [];

function checkMigrations(root, stack, base) {
  const errors = [];
  const allowed = new Set(stack.destructiveMigrations ?? []);
  const dirs = migrationDirs(root);
  for (const dir of dirs)
    for (const f of readdirSync(join(root, dir)).filter((n) => n.endsWith(".sql"))) {
      const rel = `${dir}/${f}`;
      const op = allowed.has(rel) ? null : destructiveSql(readFileSync(join(root, rel), "utf8"));
      if (op)
        errors.push(
          `${rel}: ${op} removes or rewrites data. Migrations only add; a person lists a planned removal by path in stack.json "destructiveMigrations".`,
        );
    }

  const start = branchStart(root, base);
  if (!start || dirs.length === 0) return errors;
  const sqlFiles = dirs.map((d) => `:(glob)${d}/*.sql`);
  for (const line of git(root, ["diff", "--name-status", "--no-renames", start.sha, "--", ...sqlFiles]).split("\n")) {
    const [status, path] = line.split("\t");
    if (path && status !== "A")
      errors.push(`${path}: changes a migration that already exists on ${start.name}. Add a new migration instead.`);
  }
  // drizzle-kit appends to the journal for each new migration; an entry that changes or goes away is an edit.
  for (const dir of dirs) {
    const journal = `${dir}/meta/_journal.json`;
    let before;
    try {
      before = JSON.parse(git(root, ["show", `${start.sha}:${journal}`])).entries.map((e) => e.tag);
    } catch {
      continue;
    }
    const now = existsSync(join(root, journal))
      ? JSON.parse(readFileSync(join(root, journal), "utf8")).entries.map((e) => e.tag)
      : [];
    if (before.some((tag, i) => now[i] !== tag))
      errors.push(`${journal}: an existing entry changed or was removed. Migrations are only appended.`);
  }
  return errors;
}

function branchStart(root, base) {
  for (const name of [base, "origin/main", "HEAD"]) {
    if (!name || /^0+$/.test(name)) continue; // GitHub sends an all-zeros "before" on a first push
    if (!gitOk(root, ["rev-parse", "--verify", "--quiet", `${name}^{commit}`])) continue;
    if (!gitOk(root, ["rev-parse", "--verify", "--quiet", "HEAD"])) return null;
    const sha = git(root, ["merge-base", name, "HEAD"]).trim();
    return sha ? { name, sha } : null;
  }
  return null;
}

const git = (root, args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};

function gitOk(root, args) {
  try {
    execFileSync("git", args, { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function checkCodeowners(root, env) {
  const file = join(root, ".github", "CODEOWNERS");
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  const listed = new Set(text.split("\n").map((l) => l.trim().split(/\s+/)[0]));
  const errors = codeownersPatterns()
    .filter((p) => !listed.has(p))
    .map((p) => `.github/CODEOWNERS: gate "${p}" (scripts/gates.mjs) has no owner.`);
  if (env.CI && /@owner\b/.test(text))
    errors.push(".github/CODEOWNERS: replace the @owner placeholder with real GitHub handles.");
  return errors;
}

if (process.argv[1]?.endsWith("rules-check.mjs")) {
  const errors = checkRules(process.cwd());
  for (const e of errors) console.error(e);
  if (errors.length) {
    console.error(`\nrules-check: ${errors.length} problem(s).`);
    process.exit(1);
  }
}
