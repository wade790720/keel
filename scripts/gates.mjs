// .claude/skills is not a gate: pstack's create-verification-skill writes there, and a PR review covers it.

export const GATES = [
  ".github/**",
  "**/.claude/*.json",
  ".claude/hooks/**",
  ".cursor/**",
  "scripts/**",
  "stack.json",
  "pnpm-workspace.yaml",
  ".npmrc",
  ".nvmrc",
  "AGENTS.md",
  "CLAUDE.md",
  "**/biome.json",
  "**/biome.jsonc",
  "**/tsconfig*.json",
  "**/vite.config.*",
  "**/vitest.config.*",
  "**/vitest.workspace.*",
  "**/playwright.config.*",
];

const toRegex = (glob) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*\//g, "<ANYDIR>")
      .replace(/\*\*/g, "<ANY>")
      .replace(/\*/g, "[^/]*")
      .replace(/<ANYDIR>/g, "(?:.*/)?")
      .replace(/<ANY>/g, ".*")}$`,
    "i",
  );

const MATCHERS = GATES.map(toRegex);

/** True when `rel`, a path relative to the repo root with forward slashes, is a gate. Case-insensitive, as on Windows. */
export const isGate = (rel) => MATCHERS.some((m) => m.test(rel));

/** The CODEOWNERS pattern for each gate: root-anchored, except `**` patterns, which CODEOWNERS matches at any depth. */
export const codeownersPatterns = () =>
  GATES.map((g) => {
    if (!g.startsWith("**/")) return `/${g.replace(/\/\*\*$/, "/")}`;
    return g.slice(3).includes("/") ? g : g.slice(3);
  });
