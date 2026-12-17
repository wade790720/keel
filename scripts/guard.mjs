#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { isGate } from "./gates.mjs";

const MSG = {
  gate: (p) =>
    `${p} is a gate. Agents do not change gates: write the change you propose in your report, and a person makes and commits it.`,
  gateDir: (p) => `${p} holds gates. Agents do not move or delete gates; name the files you mean.`,
  local: (p) => `${p} decides how git or Claude Code runs checks and hooks. Agents do not change it.`,
  kill: "Killing processes by name can stop someone else's program. Stop only the PID you started (Stop-Process -Id, taskkill /PID, kill <pid>).",
  force:
    "Force push, mirror push and deleting remote branches are not allowed. Push your branch as it is, or ask a person.",
  chain: "Run git push alone, after you have read the result of the step before it (tests, rebase).",
  noVerify: "Skipping hooks is not allowed. Fix what the hook reports.",
  discard:
    "This discards uncommitted work, possibly someone else's. Name the single files you mean to restore, or commit or stash first.",
  hooks: "Changing how git runs hooks or tracks files is not allowed.",
  rm: "Recursive delete of a root, home, parent or current folder is not allowed. Name the exact folder.",
  inline: "Inline code that writes files and names a gate. Write the change to a gate in your report instead.",
};

const WIN = process.platform === "win32";
const fwd = (p) => String(p).replaceAll("\\", "/");
const HOME = fwd(homedir());
const lc = (p) => (WIN ? p.toLowerCase() : p);
const within = (p, dir) => lc(p) === lc(dir) || lc(p).startsWith(`${lc(dir).replace(/\/$/, "")}/`);

function rootOf(absPath) {
  for (let dir = absPath; ; dir = posix.dirname(dir)) {
    if (existsSync(`${dir}/stack.json`)) return dir;
    if (posix.dirname(dir) === dir) return null;
  }
}

function resolveLinks(abs) {
  let head = abs;
  const tail = [];
  while (!existsSync(head)) {
    const up = posix.dirname(head);
    if (up === head) return abs;
    tail.unshift(posix.basename(head));
    head = up;
  }
  try {
    return posix.join(fwd(realpathSync.native(head)), ...tail);
  } catch {
    return abs;
  }
}

function win32OpenedPath(s) {
  return s
    .replace(/^\/([a-z])(?=\/|$)/i, "$1:") // Git Bash /c/Users -> c:/Users
    .split("/")
    .map((seg, i) => (i === 0 && /^[a-z]:$/i.test(seg) ? seg : seg.replace(/:.*$/, "")))
    .map((seg) => (seg === "." || seg === ".." ? seg : seg.replace(/[. ]+$/, "")))
    .join("/");
}

export function toAbs(p, cwd, vars = {}) {
  let s = expand(String(p).trim(), cwd, vars).replace(/^\\\\[?.]\\/, "");
  s = fwd(s);
  if (WIN) s = win32OpenedPath(s);
  const abs = /^([a-z]:)?\//i.test(s) ? s : posix.join(fwd(cwd), s);
  return resolveLinks(posix.normalize(abs).replace(/(.)\/$/, "$1"));
}

function expand(s, cwd, vars) {
  return s
    .replace(/^~(?=$|[\\/])/, HOME)
    .replace(/\$env:(USERPROFILE|HOME)\b/gi, HOME)
    .replace(/\$\{?(\w+)\}?/g, (m, name) => {
      if (name === "HOME" || name === "USERPROFILE") return HOME;
      if (name === "PWD") return fwd(cwd);
      return vars[name] ?? m;
    });
}

function protectedReason(abs, { asDir = false } = {}) {
  const root = rootOf(abs) ?? (process.env.CLAUDE_PROJECT_DIR ? fwd(process.env.CLAUDE_PROJECT_DIR) : null);
  const configDirs = [`${HOME}/.claude`, process.env.CLAUDE_CONFIG_DIR && fwd(process.env.CLAUDE_CONFIG_DIR)];
  for (const dir of configDirs.filter(Boolean))
    if (within(abs, dir) && /^settings[^/]*\.json$/i.test(posix.relative(dir, abs))) return MSG.local(abs);
  if (!root || !within(abs, root)) return null;
  const rel = abs.slice(root.length + 1);
  if (isGate(rel)) return MSG.gate(rel);
  if (/^\.git\/(config|hooks(\/|$))/i.test(rel)) return MSG.local(rel);
  if (asDir && rel === "") return MSG.gateDir(".");
  if (isDir(abs) && (asDir ? gatesUnder(root, rel).length : isGate(`${rel}/x`))) return MSG.gateDir(rel);
  return null;
}

const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

function gatesUnder(root, rel) {
  try {
    const out = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z", "--", rel || "."], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.split("\0").filter((f) => f && isGate(f));
  } catch {
    return [];
  }
}

function splitCommands(cmd, shell) {
  const out = [];
  let tokens = [];
  let targets = [];
  let inputs = [];
  let tok = "";
  let quote = null;
  let redirect = null;
  const separators = shell === "bash" ? "\n;&|(){}`" : "\n;&|";
  const endTok = () => {
    if (tok) (redirect === ">" ? targets : redirect === "<" ? inputs : tokens).push(tok);
    if (tok) redirect = null;
    tok = "";
  };
  const endSeg = () => {
    endTok();
    if (tokens.length || targets.length) out.push({ tokens, targets, inputs });
    tokens = [];
    targets = [];
    inputs = [];
    redirect = null;
  };
  const s = cmd.replace(/\d?>&\d/g, " ");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && shell === "bash" && /["\\$`]/.test(s[i + 1] ?? "")) tok += s[++i];
      else tok += c;
    } else if (c === "\\" && shell === "bash") tok += s[++i] ?? "";
    else if (c === '"' || c === "'") quote = c;
    else if (separators.includes(c)) endSeg();
    else if (c === ">" || c === "<") {
      endTok();
      redirect = c;
      while (s[i + 1] === ">" || s[i + 1] === "|") i++;
    } else if (/\s/.test(c)) endTok();
    else tok += c;
  }
  endSeg();
  return out;
}

const KEYWORDS = new Set([
  "if",
  "then",
  "else",
  "elif",
  "fi",
  "do",
  "done",
  "while",
  "until",
  "for",
  "in",
  "case",
  "esac",
  "!",
  "time",
]);
const WRAPPERS = new Set([
  "command",
  "builtin",
  "exec",
  "env",
  "nohup",
  "sudo",
  "nice",
  "xargs",
  "call",
  "start",
  "doas",
]);
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "pwsh", "powershell", "cmd"]);
const INTERPRETERS = new Set([
  "node",
  "python",
  "python3",
  "py",
  "deno",
  "bun",
  "perl",
  "ruby",
  "php",
  "tsx",
  "ts-node",
]);
const READ_ONLY = new Set(
  (
    "cat type less more head tail grep egrep fgrep rg ag wc diff cmp comm ls dir stat file tree du realpath readlink " +
    "basename dirname echo printf jq sort uniq cut tr sha256sum sha1sum md5sum shasum which where whereis test [ true " +
    "false code cursor cd pushd popd pwd sleep get-content gc select-string sls get-item gi get-childitem gci ls " +
    "get-itemproperty test-path resolve-path rvpa measure-object get-filehash write-output write-host echo " +
    "select-object where-object sort-object format-list format-table get-acl start-sleep set-location sl " +
    "get-location get-command gcm pnpm npm npx yarn pnpx corepack biome tsc vitest playwright"
  ).split(" "),
);
const WRITE_API =
  /\b(write|append|create|copy|rename|move|unlink|rm|rmdir|truncate|symlink|link|chmod|open)\w*\s*\(|\.write\w*\(|shutil\.|os\.(remove|rename|replace)/i;
const GATE_FRAGMENT =
  /\.github|\.claude|\.cursor|scripts|stack\.json|pnpm-workspace|\.npmrc|\.nvmrc|agents\.md|claude\.md|biome\.json|tsconfig|(vite|vitest|playwright)\.(config|workspace)|\.git[\\/](config|hooks)/i;

function substitutions(cmd, shell) {
  const found = [];
  for (const m of cmd.matchAll(/\$\(([^()]*(?:\([^()]*\)[^()]*)*)\)|`([^`]*)`/g)) {
    if (m[1] !== undefined) found.push(m[1]);
    else if (shell !== "powershell") found.push(m[2]); // the backtick escapes in PowerShell
  }
  return found;
}

function shellReason(cmd, ctx, depth = 0) {
  if (depth > 4) return null;
  const shell = ctx.shell;
  for (const inner of substitutions(cmd, shell)) {
    const r = shellReason(inner, ctx, depth + 1);
    if (r) return r;
  }

  for (const m of cmd.matchAll(/\[(?:system\.)?io\.(?:file|directory)\]::(?!read|exists|get)\w+\s*\(([^)]*)\)/gi))
    for (const arg of m[1].split(",")) {
      const r = protectedReason(toAbs(arg.trim().replace(/^(["'])(.*)\1$/, "$2"), ctx.cwd, ctx.vars));
      if (r) return r;
    }
  const segs = splitCommands(cmd, shell);
  const pushes = segs.filter((s) => gitCall(commandWords(s.tokens, ctx).words)?.sub === "push");
  if (pushes.length && segs.length > 1) return MSG.chain;
  const heads = segs.map((s) => name(commandWords(s.tokens, ctx).words[0]));
  const words = segs.flatMap((s) => s.tokens.map((t) => name(t)));
  const lookup =
    heads.some((h) => ["get-process", "gps", "ps", "pgrep", "tasklist"].includes(h)) ||
    /getprocessesbyname|\(\s*get-process\b/i.test(cmd);
  const stop = words.some((w) => ["stop-process", "spps", "kill", "taskkill"].includes(w)) || /\.kill\(/i.test(cmd);
  if (lookup && stop) return MSG.kill;

  let cwd = ctx.cwd;
  for (const [n, seg] of segs.entries()) {
    const { words, assigns } = commandWords(seg.tokens, ctx);
    Object.assign(ctx.vars, assigns);
    const r = segmentReason(words, seg, { ...ctx, cwd }, depth);
    if (r) return r;
    const prev = segs[n - 1];
    if (prev && SHELLS.has(name(words[0])) && words.length === 1) {
      const fed = shellReason(commandWords(prev.tokens, ctx).words.slice(1).join(" "), { ...ctx, cwd }, depth + 1);
      if (fed) return fed;
    }
    const c0 = name(words[0]);
    if (["cd", "pushd", "chdir", "set-location", "sl"].includes(c0)) {
      const to = words.find((w, i) => i > 0 && !w.startsWith("-"));
      cwd = to === undefined ? HOME : to === "-" ? cwd : toAbs(to, cwd, ctx.vars);
    }
  }
  return null;
}

const name = (w) =>
  String(w ?? "")
    .toLowerCase()
    .replace(/^.*[\\/]/, "")
    .replace(/\.exe$/, "");

function commandWords(tokens, ctx) {
  const assigns = {};
  let i = 0;
  for (;;) {
    const t = tokens[i];
    if (t === undefined) break;
    const bash = /^([A-Za-z_]\w*)=(.*)$/.exec(t);
    if (bash) {
      assigns[bash[1]] = expand(bash[2], ctx.cwd, ctx.vars);
      i++;
    } else if (/^\$\w+$/.test(t) && tokens[i + 1] === "=") {
      assigns[t.slice(1)] = expand(tokens[i + 2] ?? "", ctx.cwd, ctx.vars);
      i += 3;
    } else if (KEYWORDS.has(t)) i++;
    else if (WRAPPERS.has(name(t))) {
      i++;
      while (tokens[i]?.startsWith("-")) i++;
    } else if (t === "&" || t === ".") i++;
    else break;
  }
  return { words: tokens.slice(i).map((w) => expand(w, ctx.cwd, { ...ctx.vars, ...assigns })), assigns };
}

function segmentReason(words, { targets, inputs }, ctx, depth) {
  const [first, ...rest] = words;
  const c0 = name(first);
  const lower = rest.map((t) => t.toLowerCase());
  const abs = (p) => toAbs(p, ctx.cwd, ctx.vars);

  for (const t of targets) {
    const r = protectedReason(abs(t));
    if (r) return r;
  }
  if (!first) return null;
  if (
    Object.keys(ctx.vars).some((k) => /^(git_config|git_dir|git_work_tree)/i.test(k)) ||
    Object.values(ctx.vars).some((v) => /core\.hookspath/i.test(v))
  )
    return MSG.hooks;

  if (SHELLS.has(c0)) {
    const i = lower.findIndex((t) => /^-[a-z]*c$/.test(t) || ["-command", "/c", "/k"].includes(t));
    const e = lower.findIndex((t) => /^-e(nc|ncodedcommand)?$/.test(t));
    const nested =
      e >= 0
        ? Buffer.from(rest[e + 1] ?? "", "base64").toString("utf16le")
        : i >= 0
          ? rest.slice(i + 1).join(" ")
          : null;
    if (nested)
      return shellReason(
        nested,
        { ...ctx, shell: c0 === "pwsh" || c0 === "powershell" ? "powershell" : "bash" },
        depth + 1,
      );
  }
  if (c0 === "eval" || c0 === "invoke-expression" || c0 === "iex") return shellReason(rest.join(" "), ctx, depth + 1);

  if (["pkill", "killall", "spps"].includes(c0)) return MSG.kill;
  if (c0 === "taskkill" && lower.some((t) => /^[/-](im|fi)$/.test(t))) return MSG.kill;
  if (c0 === "stop-process" && !lower.some((t) => t === "-id" || /^-id:/.test(t))) return MSG.kill;
  if (c0 === "kill" && rest.some((t) => /\$\(|pgrep|pidof/.test(t))) return MSG.kill;
  if (c0 === "wmic" && lower.includes("process") && lower.some((t) => ["delete", "terminate"].includes(t)))
    return MSG.kill;
  if (c0 === "invoke-cimmethod" && lower.includes("terminate")) return MSG.kill;

  const recursive =
    ((c0 === "rm" || c0 === "rimraf") &&
      (c0 === "rimraf" || lower.some((t) => /^-[a-z]*r/i.test(t) || t === "--recursive"))) ||
    (["remove-item", "ri", "rd", "rmdir", "del", "erase"].includes(c0) &&
      lower.some((t) => t.startsWith("-r") || t === "/s"));
  if (recursive)
    for (const t of rest.filter(
      (t) => !t.startsWith("-") && !(c0 !== "rm" && c0 !== "rimraf" && /^\/[a-z]$/i.test(t)),
    )) {
      const target = abs(t.replace(/[\\/]\*$|^\*$/, (m) => (m === "*" ? "." : "")));
      const vital = [ctx.cwd, HOME, ctx.root].filter(Boolean).map(fwd);
      if (/^([a-z]:)?\/?$/i.test(target) || vital.some((v) => within(v, target))) return MSG.rm;
    }

  const git = gitCall(words);
  if (git) return gitReason(git, ctx);

  if (INTERPRETERS.has(c0)) {
    const inline = lower.findIndex((t) =>
      ["-e", "--eval", "-p", "--print", "-c", "-pe", "-pie", "-ne", "-le"].includes(t),
    );
    if (inline >= 0) {
      const code = rest.slice(inline + 1).join(" ");
      if (WRITE_API.test(code) && GATE_FRAGMENT.test(code)) return MSG.inline;
    }
    if (!lower.some((t) => /^-[a-z]*i/.test(t) && ["perl", "ruby"].includes(c0))) return null;
  }

  const raw = words.join(" ");
  const dotnet = /\[(system\.)?io\.(file|directory)\]::(?!(read|exists|get))/i.test(raw);
  if (
    READ_ONLY.has(c0) &&
    !dotnet &&
    !(c0 === "find" && lower.some((t) => ["-delete", "-exec", "-execdir"].includes(t)))
  )
    return null;
  if (c0 === "sed" && !lower.some((t) => /^-[a-z]*i|^--in-place/.test(t))) return null;
  if (c0 === "awk" && !lower.includes("inplace")) return null;

  const moves = [
    "rm",
    "mv",
    "move",
    "move-item",
    "mi",
    "rename-item",
    "ren",
    "remove-item",
    "ri",
    "rd",
    "rmdir",
    "del",
    "rimraf",
  ].includes(c0);
  const copy = ["cp", "copy", "copy-item", "cpi", "xcopy", "install"].includes(c0);
  const named = rest.filter((t) => !t.startsWith("-"));
  const destFlag = rest.findIndex((t) => /^(-destination|-t|--target-directory)$/i.test(t));
  const args = !copy
    ? dotnet
      ? words
      : rest
    : destFlag >= 0
      ? [rest[destFlag + 1]]
      : rest.some((t) => /^--target-directory=/.test(t))
        ? rest.filter((t) => /^--target-directory=/.test(t))
        : named.slice(-1);
  for (const piece of args.filter(Boolean).flatMap((t) => t.split(/[(),{}]/))) {
    const p = piece.replace(/^-{1,2}[\w-]+[:=]|^(of|if|out|file|path|dest|destination)=/i, "");
    if (!p || /^-/.test(p) || /^[a-z]+:\/\//i.test(p) || /^\$_/.test(p)) continue;
    const r = protectedReason(abs(p), { asDir: moves });
    if (r) return r;
  }
  // A link's target is relative to the link: ln -s ../../scripts apps/web/tools points at a gate folder.
  if (c0 === "ln" || c0 === "mklink") {
    const names = rest.filter((t) => !/^[-/][a-z]+$/i.test(t));
    const link = names.at(c0 === "ln" ? -1 : 0);
    for (const t of names.filter((n) => n !== link)) {
      const r = protectedReason(toAbs(t, posix.dirname(abs(link ?? ".")), ctx.vars), { asDir: true });
      if (r) return r;
    }
  }
  if (c0 === "patch") {
    const i = lower.findIndex((t) => t === "-i" || t === "--input");
    const r = diffTargetsReason(i >= 0 ? rest[i + 1] : inputs[0], ctx);
    if (r) return r;
  }
  return null;
}

function gitCall(words) {
  if (name(words[0]) !== "git") return null;
  const globals = [];
  let i = 1;
  while (i < words.length && words[i].startsWith("-")) {
    const takes = ["-C", "-c", "--git-dir", "--work-tree", "--namespace"].includes(words[i]);
    globals.push(words[i], ...(takes ? [words[i + 1]] : []));
    i += takes ? 2 : 1;
  }
  return i < words.length ? { sub: words[i].toLowerCase(), args: words.slice(i + 1), globals } : null;
}

const restoresOwnChange = (source) => source === undefined || source.toUpperCase() === "HEAD";

function gitReason({ sub, args, globals }, ctx) {
  const flags = args.filter((a) => a.startsWith("-"));
  const paths = args.slice(args.indexOf("--") + 1);
  const dashDash = args.includes("--");
  const cdir = globals.indexOf("-C");
  const cwd = cdir >= 0 ? toAbs(globals[cdir + 1], ctx.cwd, ctx.vars) : ctx.cwd;
  const abs = (p) => toAbs(p, cwd, ctx.vars);

  if (
    globals.some((g) => /core\.hookspath|core\.fsmonitor/i.test(g)) ||
    globals.some((g) => /^--(git-dir|work-tree)/.test(g))
  )
    return MSG.hooks;
  if (flags.includes("--no-verify")) return MSG.noVerify;
  if (sub === "push") {
    if (flags.some((f) => /^--(force|mirror|delete|prune)/.test(f) || /^-[a-z]*[fd][a-z]*$/i.test(f))) return MSG.force;
    if (args.some((a) => !a.startsWith("-") && /^[+:]/.test(a))) return MSG.force;
  }
  if (sub === "commit" && flags.some((f) => /^-[a-z]*n[a-z]*$/i.test(f))) return MSG.noVerify;
  if (sub === "reset" && flags.some((f) => ["--hard", "--merge", "--keep"].includes(f))) return MSG.discard;
  if (sub === "clean" && flags.some((f) => /^-[a-z]*f/i.test(f) || f === "--force")) return MSG.discard;
  if (sub === "stash" && ["drop", "clear"].includes(args[0])) return MSG.discard;
  if (sub === "config" && args.some((a) => /core\.hookspath|core\.fsmonitor|^include\./i.test(a))) return MSG.hooks;
  if (sub === "update-index" && flags.some((f) => /assume-unchanged|skip-worktree/.test(f))) return MSG.hooks;
  if ((sub === "switch" || sub === "checkout") && flags.some((f) => ["-f", "--force", "--discard-changes"].includes(f)))
    return MSG.discard;

  const restores =
    (sub === "checkout" && dashDash) ||
    (sub === "restore" && !(flags.includes("--staged") && !flags.includes("--worktree")));
  if (restores) {
    const files = (dashDash ? paths : args.filter((a) => !a.startsWith("-"))).filter(Boolean);
    const source =
      sub === "checkout"
        ? args.slice(0, args.indexOf("--")).find((a) => !a.startsWith("-"))
        : (flags.find((f) => /^--source=/.test(f))?.slice(9) ??
          (flags.includes("-s") ? args[args.indexOf("-s") + 1] : undefined));
    for (const f of files) {
      if (/[*?]/.test(f) || isDir(abs(f))) return MSG.discard;
      const r = protectedReason(abs(f));
      if (r && !restoresOwnChange(source)) return r;
    }
  }
  if (sub === "rm" || sub === "mv") {
    for (const f of args.filter((a) => !a.startsWith("-"))) {
      const r = protectedReason(abs(f), { asDir: true });
      if (r) return r;
    }
  }
  if (sub === "apply" || sub === "am") {
    for (const f of args.filter((a) => !a.startsWith("-"))) {
      const r = diffTargetsReason(abs(f), { ...ctx, cwd });
      if (r) return r;
    }
  }
  return null;
}

function diffTargetsReason(file, ctx) {
  if (!file) return null;
  let text;
  try {
    text = readFileSync(toAbs(file, ctx.cwd, ctx.vars), "utf8");
  } catch {
    return null;
  }
  const root = ctx.root ?? rootOf(toAbs(".", ctx.cwd));
  for (const m of text.matchAll(/^(?:\+\+\+|---) [ab]\/(\S+)/gm)) {
    const r = root && protectedReason(posix.join(root, m[1]));
    if (r) return r;
  }
  return null;
}

const WRITE_TOOL =
  /^(Edit|Write|MultiEdit|NotebookEdit)$|^mcp__.*(write|edit|create|move|rename|delete|remove|copy|upload|put|append|patch|save)/i;

export function check(call) {
  const tool = call?.tool_name ?? "";
  const input = call?.tool_input ?? {};
  const cwd = fwd(call?.cwd ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
  const ctx = { cwd, root: rootOf(toAbs(".", cwd)), vars: {}, shell: tool === "PowerShell" ? "powershell" : "bash" };
  if (tool === "Bash" || tool === "PowerShell") return shellReason(String(input.command ?? ""), ctx);
  if (WRITE_TOOL.test(tool)) {
    for (const [key, value] of Object.entries(input))
      if (typeof value === "string" && /path|file|dest|target|source|dir|^to$|^from$/i.test(key)) {
        const r = protectedReason(toAbs(value, cwd));
        if (r) return r;
      }
  }
  return null;
}

const sha = (file) => {
  try {
    return createHash("sha256").update(readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
};

export function gateState(root) {
  const state = {};
  for (const f of gatesUnder(root, "")) state[f] = sha(join(root, f));
  for (const f of [
    ".git/config",
    `${HOME}/.claude/settings.json`,
    process.env.CLAUDE_CONFIG_DIR && `${fwd(process.env.CLAUDE_CONFIG_DIR)}/settings.json`,
  ])
    if (f) state[f] = sha(f.startsWith(".git/") ? join(root, f) : f);
  return state;
}

export function changedGates(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((f) => (before[f] ?? null) !== (after[f] ?? null))
    .sort();
}

const snapshotFile = (root, session) =>
  join(
    tmpdir(),
    "keel-guard",
    `${createHash("sha1").update(lc(root)).digest("hex").slice(0, 12)}-${String(session ?? "none").replace(/\W/g, "")}.json`,
  );

function layer2(mode, call) {
  const root = rootOf(toAbs(".", fwd(call?.cwd ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd())));
  if (!root) return 0;
  const file = snapshotFile(root, call?.session_id);
  const now = gateState(root);
  if (mode === "snapshot" || !existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(now));
    return 0;
  }
  const changed = changedGates(JSON.parse(readFileSync(file, "utf8")), now);
  if (!changed.length) return 0;
  process.stderr.write(
    `scripts/guard.mjs: these gates changed during this session: ${changed.join(", ")}.\n` +
      "Agents do not change gates. Restore each one (git restore <file>, or delete a file you added) and write the change you propose in your report. " +
      "If a person changed it, say so in your report.\n",
  );
  // A Stop hook that blocks once makes the agent deal with it; blocking again would loop.
  return call?.hook_event_name === "Stop" && call?.stop_hook_active ? 0 : 2;
}

if (process.argv[1]?.endsWith("guard.mjs")) {
  let call;
  try {
    call = JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    process.exit(0);
  }
  const mode = process.argv[2];
  if (mode === "snapshot" || mode === "verify") process.exit(layer2(mode, call));
  const reason = check(call);
  if (reason) {
    process.stderr.write(`Blocked by scripts/guard.mjs: ${reason}\n`);
    process.exit(2);
  }
}
