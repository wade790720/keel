import assert from "node:assert/strict";
import { execSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { changedGates, check, gateState } from "./guard.mjs";

const guard = fileURLToPath(new URL("./guard.mjs", import.meta.url));
const repo = fileURLToPath(new URL("..", import.meta.url));
const B = (command) => ({ tool_name: "Bash", tool_input: { command }, cwd: repo });
const P = (command) => ({ tool_name: "PowerShell", tool_input: { command }, cwd: repo });
const E = (file_path) => ({ tool_name: "Edit", tool_input: { file_path }, cwd: repo });
const W = (file_path) => ({ tool_name: "Write", tool_input: { file_path }, cwd: repo });

const expectAll = (cases) => {
  for (const [call, want] of cases) {
    const got = check(call) ? "block" : "allow";
    assert.equal(got, want, `${want}: ${JSON.stringify(call.tool_input)}`);
  }
};
const blocks = (calls) => expectAll(calls.map((c) => [c, "block"]));
const allows = (calls) => expectAll(calls.map((c) => [c, "allow"]));

test("kills by name are blocked in every form; kills by PID are not", () => {
  blocks([
    B("taskkill /F /IM python.exe"),
    B('taskkill /F /FI "IMAGENAME eq node.exe"'),
    B("pkill -f vite"),
    B("killall node"),
    B("kill $(pgrep node)"),
    B('bash -lc "pkill node"'),
    B("wmic process where name='node.exe' delete"),
    B("ps aux | grep vite | awk '{print $2}' | xargs kill"),
    P("Stop-Process -Name node"),
    P("Get-Process python | Stop-Process -Force"),
    P("Get-Process -Name node | ForEach-Object { Stop-Process -Id $_.Id -Force }"),
    P("[System.Diagnostics.Process]::GetProcessesByName('node') | ForEach-Object Kill"),
    P("(Get-Process node).Kill()"),
    B('powershell -NoProfile -Command "Stop-Process -Name node"'),
  ]);
  allows([B("taskkill /PID 4242 /F"), P("Stop-Process -Id 4242"), B("kill 4242"), B("grep -rn pkill scripts")]);
});

test("force, chained and hook-skipping pushes are blocked however they are wrapped", () => {
  blocks([
    B("git push --force origin main"),
    B("git push origin main -f"),
    B("git push --force-with-lease"),
    B("git -C . push -f"),
    B("git push origin +main"),
    B("git push origin :main"),
    B("git push --mirror"),
    B("pnpm test && git push"),
    B("pnpm test\ngit push origin main"),
    B("git push origin main 2>&1 | tail -5"),
    B("if pnpm test; then git push origin feat; fi"),
    B("(git push --force origin main)"),
    B("env git push --force origin main"),
    B("command git push --force origin main"),
    B("\\git push --force origin main"),
    B("git push \\--force origin main"),
    B('echo "git push --force origin main" | sh'),
    B('eval "git push --force origin main"'),
    B("echo $(git push --force origin main)"),
    B("git push --no-verify origin main"),
    B("git commit -n -m x"),
    B("git -c core.hooksPath=/dev/null commit -m x"),
    B("GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x"),
    B("git config core.hooksPath /dev/null"),
  ]);
  allows([
    B("git push origin feat:feat"),
    B("git push origin add-f-string"),
    B("git push -u origin PROJ-12-f"),
    B('git commit -m "docs: say when to git push; no code"'),
    B("git push origin main 2>/dev/null"),
    B("git push"),
  ]);
});

test("discarding uncommitted work is blocked; restoring one named file is not", () => {
  blocks([
    B("git reset --hard origin/main"),
    B("git clean -fdx"),
    B("git checkout -- ."),
    B("git restore ."),
    B("git checkout -f main"),
    B("git stash drop"),
    B("git checkout old-branch -- stack.json scripts"),
  ]);
  allows([
    B("git restore apps/api/src/app.ts"),
    B("git checkout -- apps/web/src/App.tsx"),
    B("git restore --staged ."),
  ]);
});

test("recursive deletes of a root, home, the current folder or above are blocked", () => {
  blocks([
    B("rm -rf ~"),
    B('rm -rf "$HOME"'),
    B("rm -rf ~/.."),
    B("rm -rf /*"),
    B("rm -rf //"),
    B("rm -rf \\/"),
    B("rm -rf .."),
    B("rm -r -f ../.."),
    B("rm -rf ."),
    B("rm -rf $PWD"),
    B('rm -rf "$PWD"'),
    P(`Remove-Item "${homedir()}" -Recurse`),
    P("Remove-Item -Recurse -Force .\\"),
    P('Remove-Item -Recurse -Force ".\\*"'),
  ]);
  allows([B("rm -rf apps/web/dist"), B("rm -rf node_modules .turbo"), P("Remove-Item apps\\web\\dist -Recurse")]);
});

test("shell writes to gates are blocked in any command, path form or flag form", () => {
  blocks([
    B("echo {} > stack.json"),
    B("echo x >| scripts/gates.mjs"),
    B("echo {} >stack.json"),
    B("sed -i s/error/off/ biome.json"),
    B("sed -i s/x/y/ apps/web/../../stack.json"),
    B("cd scripts && rm gates.mjs"),
    B("D=scripts; rm $D/gates.mjs"),
    B("rm -rf scripts"),
    B("rm -rf .claude"),
    B("mv scripts /tmp/gone"),
    B("install -m 644 x.mjs scripts/gates.mjs"),
    B("cp --target-directory=scripts x.mjs"),
    B("cp /tmp/x apps/web/biome.json"),
    B('perl -pi -e "s/a/b/" scripts/gates.mjs'),
    B("dd if=x.mjs of=scripts/gates.mjs"),
    B("curl -o scripts/gates.mjs http://example.invalid/x"),
    B("node -e \"require('fs').appendFileSync('scripts' + '/gates.mjs', 'x')\""),
    B("patch scripts/gates.mjs < p.diff"),
    B("git checkout origin/main -- scripts/gates.mjs"),
    B("git restore --source=HEAD~1 scripts/guard.mjs"),
    B("git rm scripts/guard.mjs"),
    B("ln -s ../../scripts apps/web/tools"),
    B("cmd /c mklink /J apps\\web\\tools scripts"),
    B("echo x > ~/.claude/settings.json"),
    B('echo "[core] hooksPath = /dev/null" >> .git/config'),
    P("Copy-Item x.mjs -Destination scripts/gates.mjs -Force"),
    P("[System.IO.File]::WriteAllText('scripts/gates.mjs','x')"),
    P("Set-Content -Path:scripts/gates.mjs -Value x"),
    P("Invoke-WebRequest -Uri https://example.invalid/x -OutFile scripts/gates.mjs"),
    P("'x' | Out-File -FilePath scripts/gates.mjs"),
    P("New-Item -ItemType Junction -Path apps/web/tools -Target scripts"),
  ]);
  allows([
    B("cat biome.json"),
    B("node scripts/stack-check.mjs"),
    B("node -e \"console.log(require('./stack.json').name)\""),
    B("sed -n 1,20p scripts/gates.mjs"),
    B("grep -rn release .github"),
    B("cp stack.json /tmp/stack.json"),
    B("echo hi > apps/api/src/note.txt"),
    B("pnpm check 2>&1 | tail -20"),
    B("pnpm test | tee out/log.txt"),
    B("git status && git diff"),
    B("git diff -- .github/workflows/ci.yml"),
    B('echo "rm -rf /"'),
    B("mkdir -p apps/web/src/components"),
    P("Get-Content .github/workflows/ci.yml"),
    P("Remove-Item tmp/a.txt"),
  ]);
});

test("Edit, Write and file-writing MCP tools stay off gates in any spelling of the path", () => {
  const root = mkdtempSync(join(tmpdir(), "guard-"));
  const wt = join(root, ".claude", "worktrees", "t1");
  for (const dir of [root, wt]) {
    mkdirSync(join(dir, "apps", "api", "src"), { recursive: true });
    writeFileSync(join(dir, "stack.json"), "{}");
  }
  const win = process.platform === "win32";
  const paths = [
    join(root, "biome.json"),
    join(root, "BIOME.JSON"),
    join(root, ".GitHub", "workflows", "ci.yml"),
    `${root}/./biome.json`,
    `${root}/scripts/../stack.json`,
    join(root, "apps", "web", "biome.json"),
    join(root, "apps", "api", "tsconfig.json"),
    join(root, "apps", "web", ".claude", "settings.json"),
    join(root, "vitest.workspace.ts"),
    join(root, ".git", "config"),
    join(wt, "scripts", "guard.mjs"),
    ...(win
      ? [
          `\\\\?\\${join(root, "scripts", "gates.mjs")}`,
          `/${root[0].toLowerCase()}${root.slice(2).replaceAll("\\", "/")}/scripts/gates.mjs`,
          join(root, "stack.json::$DATA"),
          join(root, "stack.json."),
          join(root, "scripts.", "guard.mjs"),
        ]
      : []),
  ];
  for (const p of paths) assert.ok(check({ tool_name: "Write", tool_input: { file_path: p } }), `should block: ${p}`);
  assert.ok(check({ tool_name: "mcp__fs__write_file", tool_input: { path: join(root, "stack.json") } }));
  assert.ok(check(E(join(homedir(), ".claude", "settings.json"))));
  assert.ok(check(W(".claude/settings.local.json")));
  for (const p of [join(root, "apps", "api", "src", "app.ts"), join(root, ".claude", "skills", "verify", "SKILL.md")])
    assert.equal(check({ tool_name: "Write", tool_input: { file_path: p } }), null, `should allow: ${p}`);
  assert.equal(check({ tool_name: "mcp__fs__read_file", tool_input: { path: join(root, "stack.json") } }), null);
});

test("a write through a link into a gate folder is blocked", () => {
  const root = mkdtempSync(join(tmpdir(), "guard-link-"));
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, "apps", "web"), { recursive: true });
  writeFileSync(join(root, "stack.json"), "{}");
  writeFileSync(join(root, "scripts", "guard.mjs"), "");
  const link = join(root, "apps", "web", "tools");
  const made = spawnSync(
    process.platform === "win32" ? "cmd" : "ln",
    process.platform === "win32"
      ? ["/c", "mklink", "/J", link, join(root, "scripts")]
      : ["-s", join(root, "scripts"), link],
  );
  assert.equal(made.status, 0, String(made.stderr));
  assert.match(
    check({ tool_name: "Edit", tool_input: { file_path: join(link, "guard.mjs") } }) ?? "",
    /scripts\/guard\.mjs is a gate/,
  );
});

test("the snapshot layer reports any changed, added or removed gate, however it was changed", () => {
  const root = mkdtempSync(join(tmpdir(), "guard-snap-"));
  const git = (args) => execSync(`git ${args}`, { cwd: root, stdio: "ignore" });
  git("init -q");
  writeFileSync(join(root, "stack.json"), "{}");
  mkdirSync(join(root, "scripts"));
  writeFileSync(join(root, "scripts", "guard.mjs"), "a");
  writeFileSync(join(root, "README.md"), "x");
  const before = gateState(root);
  writeFileSync(join(root, "scripts", "guard.mjs"), "b");
  writeFileSync(join(root, "biome.json"), "{}");
  writeFileSync(join(root, "README.md"), "y");
  assert.deepEqual(changedGates(before, gateState(root)), ["biome.json", "scripts/guard.mjs"]);

  const run = (mode, extra = {}) =>
    spawnSync(process.execPath, [guard, mode], {
      input: JSON.stringify({ session_id: `t${process.pid}`, cwd: root, ...extra }),
      encoding: "utf8",
    });
  assert.equal(run("snapshot").status, 0);
  assert.equal(run("verify").status, 0);
  writeFileSync(join(root, "stack.json"), '{"loose":true}');
  const changed = run("verify");
  assert.equal(changed.status, 2);
  assert.match(changed.stderr, /these gates changed during this session: stack\.json/);
  assert.equal(run("verify", { hook_event_name: "Stop", stop_hook_active: true }).status, 0);
});

test("as a hook it exits 2 with the reason, and 0 otherwise", () => {
  const run = (call) => spawnSync(process.execPath, [guard], { input: JSON.stringify(call), encoding: "utf8" });
  const blocked = run(B("sed -i s/strict/loose/ biome.json"));
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /is a gate/);
  assert.equal(run(B("git status")).status, 0);
});
