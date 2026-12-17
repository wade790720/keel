import { dirname, posix } from "node:path";
import { parseSync } from "oxc-parser";

const ws = "^[^/]+/[^/]+/";
export const isApiFile = (f) => new RegExp(`${ws}src/(api\\.ts|api/)`).test(f);
export const isHttp = (f) => new RegExp(`${ws}src/http\\.ts$`).test(f);
export const isDbClient = (f) => new RegExp(`${ws}src/db/(client\\.ts|[^/]+\\.test\\.ts)$`).test(f);
export const isTest = (f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f) || new RegExp(`${ws}e2e/`).test(f);

const GLOBALS = new Set(["window", "globalThis", "self", "global", "navigator", "document"]);
const NETWORK = new Set(["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "sendBeacon"]);
const BODY_READS = new Set(["json", "text", "arrayBuffer", "blob", "formData", "bytes", "parseBody"]);
const SKIPS = new Set(["skip", "only", "todo", "fixme", "fails", "fail", "skipIf", "runIf", "concurrentIf"]);
const TEST_APIS = new Set(["it", "test", "describe", "suite", "bench", "context"]);
const FOCUS_CALLS = new Set(["xit", "xdescribe", "xtest", "fit", "fdescribe", "ftest"]);
const DRIVER = /^(pg|@electric-sql\/pglite|drizzle-orm\/(pglite|node-postgres))(\/|$)/;
const SUPPRESSION =
  /biome-ignore|@ts-ignore|@ts-expect-error|@ts-nocheck|eslint-disable|oxlint-disable|(c8|v8|istanbul)\s+ignore/;

const MSG = {
  suppression: "suppression comment. Fix what the check reports; if the rule is wrong, a person changes its config.",
  skip: "skipped, focused or expected-to-fail test. Make the test pass, or delete it in a change a person reviews.",
  network:
    "network call outside src/api.ts or src/api/. Add a function there that parses the response with packages/schema.",
  dynamicGlobal: "global looked up by a computed name. Name what you use, so the checks can see it.",
  body: "body read outside src/api.ts, src/api/ and src/http.ts. Read responses in src/api and request bodies with readBody in src/http.ts.",
  unparsed:
    "response body not passed straight to a schema from a workspace package, as in Item.parse(await res.json()).",
  driver: "database driver opened outside src/db/client.ts. Use openDb and the Db it returns.",
  dynamicImport: "import of a computed name. Import a fixed module name, so the checks can see it.",
};

function propName(node) {
  const p = node.property;
  if (!node.computed) return p.name;
  if (p.type === "Literal" && typeof p.value === "string") return p.value;
  if (p.type === "TemplateLiteral" && p.expressions.length === 0) return p.quasis[0].value.cooked;
  return null;
}

function staticString(node) {
  if (!node) return null;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return null;
}

const RUNTIME_TS = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSExternalModuleReference",
  "TSImportEqualsDeclaration",
  "TSInstantiationExpression",
]);
const isTypeOnly = (node) => node.type.startsWith("TS") && !RUNTIME_TS.has(node.type);

function walk(node, visit, parent = null) {
  if (!node || typeof node.type !== "string") return;
  if (isTypeOnly(node)) return;
  visit(node, parent);
  for (const key in node) {
    if (key === "type" || key === "start" || key === "end") continue;
    const value = node[key];
    if (Array.isArray(value)) for (const child of value) walk(child, visit, node);
    else if (value && typeof value === "object") walk(value, visit, node);
  }
}

const WRAPPERS = new Set([
  "AwaitExpression",
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
]);

export function codeProblems(rel, text, { localPackages }) {
  const lang = /\.[cm]?tsx?$/.test(rel) ? (rel.endsWith("x") ? "tsx" : "ts") : rel.endsWith("x") ? "jsx" : "js";
  const parsed = parseSync(rel.replace(/\.[^.]+$/, `.${lang}`), text);
  if (parsed.errors.length) return [{ offset: 0, msg: `does not parse: ${parsed.errors[0].message}` }];

  const problems = [];
  const add = (node, msg) => problems.push({ offset: node.start, msg });
  for (const c of parsed.comments) if (SUPPRESSION.test(c.value)) add(c, MSG.suppression);

  const apiFile = isApiFile(rel);
  const test = isTest(rel);
  const bodyAllowed = apiFile || isHttp(rel) || test;
  const parents = new Map();
  const workspaceImports = new Set();
  const bodyReads = [];

  walk(parsed.program, (node, parent) => {
    parents.set(node, parent);
    const module = moduleSource(node);
    if (module !== undefined) {
      if (module === null) return add(node, MSG.dynamicImport);
      if (DRIVER.test(module) && !isDbClient(rel)) add(node, MSG.driver);
      if (module.startsWith(".")) {
        const workspace = rel.split("/").slice(0, 2).join("/");
        const target = posix.normalize(posix.join(dirname(rel), module));
        if (target !== workspace && !target.startsWith(`${workspace}/`))
          add(node, `"${module}" reaches into another package. Import it by its package name.`);
      }
      if (node.type === "ImportDeclaration" && localPackages.some((p) => module === p || module.startsWith(`${p}/`)))
        for (const s of node.specifiers) workspaceImports.add(s.local.name);
    }

    if (node.type === "Identifier" && !apiFile && NETWORK.has(node.name) && isReference(node, parent))
      add(node, MSG.network);
    if (node.type === "Identifier" && node.name === "createRequire" && !isDbClient(rel)) add(node, MSG.driver);
    if (
      node.type === "CallExpression" &&
      node.callee.type === "Identifier" &&
      node.callee.name === "require" &&
      !isDbClient(rel)
    )
      add(node, MSG.driver);

    if (node.type === "MemberExpression") {
      const name = propName(node);
      const onGlobal = node.object.type === "Identifier" && GLOBALS.has(node.object.name);
      if (onGlobal && name === null) add(node, MSG.dynamicGlobal);
      if (!apiFile && NETWORK.has(name) && onGlobal) add(node, MSG.network);
      // `fail` marks an expected failure on the test API (test.fail), but is an ordinary assertion on assert.
      if (test && SKIPS.has(name) && (name !== "fail" || rootName(node.object, TEST_APIS))) add(node, MSG.skip);
      if (
        BODY_READS.has(name) &&
        parent?.type === "CallExpression" &&
        parent.callee === node &&
        (name === "parseBody" || parent.arguments.length === 0)
      ) {
        if (!bodyAllowed) add(node, MSG.body);
        else if (apiFile && !test) bodyReads.push(parent);
      }
    }
    if (node.type === "VariableDeclarator" && node.id.type === "ObjectPattern") {
      const fromGlobal = node.init?.type === "Identifier" && GLOBALS.has(node.init.name);
      for (const p of node.id.properties) {
        const key = p.type === "Property" ? (p.computed ? staticString(p.key) : p.key.name) : null;
        if (fromGlobal && (key === null || (!apiFile && NETWORK.has(key))))
          add(p, key === null ? MSG.dynamicGlobal : MSG.network);
        if (test && SKIPS.has(key)) add(p, MSG.skip);
      }
    }
    if (test && node.type === "CallExpression") {
      if (node.callee.type === "Identifier" && FOCUS_CALLS.has(node.callee.name)) add(node, MSG.skip);
      for (const arg of node.arguments)
        if (arg.type === "ObjectExpression")
          for (const p of arg.properties)
            if (
              p.type === "Property" &&
              !p.computed &&
              SKIPS.has(p.key.name) &&
              !(p.value.type === "Literal" && p.value.value === false)
            )
              add(p, MSG.skip);
    }
  });

  for (const read of bodyReads) if (!reachesSchemaParse(read, parents, workspaceImports)) add(read, MSG.unparsed);
  return problems;
}

function reachesSchemaParse(read, parents, workspaceImports) {
  let node = read;
  let parent = parents.get(node);
  while (
    WRAPPERS.has(parent?.type) ||
    (parent?.type === "CallExpression" && parent.arguments[0] === node && isJsonParse(parent.callee))
  ) {
    node = parent;
    parent = parents.get(node);
  }
  return Boolean(
    parent?.type === "CallExpression" &&
      parent.arguments[0] === node &&
      parent.callee.type === "MemberExpression" &&
      ["parse", "safeParse", "parseAsync"].includes(propName(parent.callee)) &&
      rootName(parent.callee.object, workspaceImports),
  );
}

function moduleSource(node) {
  switch (node.type) {
    case "ImportDeclaration":
    case "ExportAllDeclaration":
      return staticString(node.source);
    case "ExportNamedDeclaration":
      return node.source ? staticString(node.source) : undefined;
    case "ImportExpression":
      return staticString(node.source);
    case "TSExternalModuleReference":
      return staticString(node.expression);
    case "CallExpression":
      return node.callee.type === "Identifier" && node.callee.name === "require"
        ? staticString(node.arguments[0])
        : undefined;
    default:
      return undefined;
  }
}

function isReference(node, parent) {
  if (!parent) return true;
  if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) return false;
  if (
    (parent.type === "Property" || parent.type === "MethodDefinition" || parent.type === "PropertyDefinition") &&
    parent.key === node &&
    !parent.computed &&
    !(parent.shorthand && parent.value === node)
  )
    return false;
  if (parent.type === "ImportSpecifier" && parent.imported === node && parent.local !== node) return false;
  if (parent.type === "ExportSpecifier" || parent.type === "LabeledStatement") return false;
  if (
    (parent.type === "FunctionDeclaration" ||
      parent.type === "VariableDeclarator" ||
      parent.type === "ClassDeclaration") &&
    parent.id === node
  )
    return false;
  return true;
}

const isJsonParse = (callee) =>
  callee.type === "MemberExpression" &&
  callee.object.type === "Identifier" &&
  callee.object.name === "JSON" &&
  propName(callee) === "parse";

function rootName(node, names) {
  while (node.type === "MemberExpression") node = node.object;
  return node.type === "Identifier" && names.has(node.name);
}
