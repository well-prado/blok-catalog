// The catalog's static rules, run by `bun run gate`. Each problem names its rule, so a test can break one rule at a
// time and see that rule, and only it, go red (scripts/checks.test.ts).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { buildIndex, buildNodesMd, findConnectors, findCopies, findNodes, findRecipes, readJson, RECIPE_PARTS, type Found, type NodePack, type Recipe } from "./index";

export const RULES = {
  manifest: "connector.json matches its folders; package.json, README.md, fake/, tests/ and examples/ are there",
  contract:
    "closed output, errors and effects declared, id matches its folder, handler next to it; an outage or rate-limit error is retryable",
  env: "handlers never read process.env or Bun.env (secrets come only from ctx.connections)",
  secret: "no likely hard-coded secret",
  imports: "a connector imports only its own files (its fake and tests may also import kit/)",
  auth: "connector.json says how the service signs an app in (auth) and which read proves that a connection works (test)",
  index: "index.json and NODES.md match the folders (bun run index)",
  node: "a single node (nodes/<family>/<name>/): node.json matches it; a closed contract with errors and effects; a handler, its <name>.test.json, README.md and CHANGELOG.md",
  recipe: "recipe.json matches its folder and names catalog connectors and @blok blocks; it holds only app files, a README and tests",
  standard:
    "STANDARD.md: common error codes (or <connector>_ ones), rate_limited/upstream_unavailable retryable, implements fits its interface, <node>.test.json beside every contract, README names each node",
} as const;
export type Rule = keyof typeof RULES;
export type Problem = { rule: Rule; at: string; message: string };

const SECRETS: [string, RegExp][] = [
  ["a Telegram bot token", /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/],
  ["a Stripe live key", /\b[rs]k_live_[0-9A-Za-z]{16,}/],
  ["an OpenAI key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/],
  ["a Slack token", /\bxox[abposr]-[A-Za-z0-9-]{10,}/],
  ["an AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["a GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36}\b/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
// Handlers only: a long literal assigned to a secret-sounding name. Fakes and tests hold short fake values, or
// one character repeated where a key must have its length.
const SECRET_LITERAL = /\b(?:api[_-]?key|secret|token|password|passwd)\b["']?\s*[:=]\s*["'`](?!(.)\1+["'`])[^"'`\s]{20,}["'`]/i;
const ENV = /\b(?:process|Bun)\s*\.\s*env\b|\bprocess\s*\[\s*["']env["']\s*\]|\bimport\.meta\.env\b/;
// shortcut: a regex, not a parser; a computed specifier (import(name)) is not seen. Upgrade to Bun.Transpiler's scanImports if one slips by.
// `from` right after a quote or a hyphen is a word in a string ("from", "x-from"), not an import.
const IMPORT = /(?:(?<!["'-])\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g;
const CODE = /\.(?:[cm]?[jt]sx?)$/;

// Every object in an output schema says additionalProperties: false, nested ones and array items included.
function closed(schema: any): boolean {
  if (!schema || typeof schema !== "object") return true;
  if (schema.type === "object" || schema.properties) {
    return schema.additionalProperties === false && Object.values(schema.properties ?? {}).every(closed);
  }
  return schema.type === "array" ? closed(schema.items) : true;
}

const isStrings = (v: unknown) => Array.isArray(v) && v.every((s) => typeof s === "string");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const files = (root: string, dir: string, pattern = "**/*") =>
  (existsSync(join(root, dir)) ? [...new Bun.Glob(pattern).scanSync({ cwd: join(root, dir) })] : [])
    .filter((f) => !f.startsWith("node_modules/") && !f.includes("/node_modules/"))
    .sort()
    .map((f) => join(dir, f));

function checkManifest(root: string, c: Found, add: (r: Rule, at: string, m: string) => void) {
  const at = join(c.dir, "connector.json");
  const m = c.manifest;
  if (!m) return add("manifest", c.dir, "no connector.json: the folder is not a connector");
  if (m.name !== c.name || m.category !== c.category)
    add("manifest", at, `name/category must be its folders: "${c.name}" in "${c.category}"`);
  for (const k of ["version", "description"]) if (typeof m[k] !== "string" || !m[k]) add("manifest", at, `no ${k}`);
  if (!isStrings(m.keywords) || !m.keywords.length) add("manifest", at, "keywords must be a non-empty list of words");
  for (const { file, contract } of [{ file: at, contract: m }, ...c.contracts])
    if (contract.icon !== undefined && !/^[a-z0-9-]+$/.test(contract.icon))
      add("manifest", file, `icon "${contract.icon}" is not a name: lower-case letters, digits and -`);
  const ids = c.contracts.map((x) => x.contract.id).sort();
  if (!ids.length) add("manifest", c.dir, "no node: nodes/v1/<connector>/<node>/<node>.contract.json");
  if (!same([...(m.nodes ?? [])].sort(), ids)) add("manifest", at, `nodes must list its contracts: ${JSON.stringify(ids)}`);
  const pkgPath = join(root, c.dir, "package.json");
  const pkg = existsSync(pkgPath) ? readJson(pkgPath) : null;
  if (!pkg) add("manifest", c.dir, "no package.json");
  else if (!same(m.dependencies ?? {}, pkg.dependencies ?? {}))
    add("manifest", at, "dependencies must equal package.json dependencies");
  for (const x of c.contracts)
    for (const handle of Object.keys(x.contract.connections ?? {}))
      if (!m.connections?.[handle]) add("manifest", at, `connection "${handle}" (${x.contract.id}) is not described`);
  if (!existsSync(join(root, c.dir, "README.md"))) add("manifest", c.dir, "no README.md");
  if (!files(root, join(c.dir, "fake"), "**/*.ts").length) add("manifest", c.dir, "no fake/: a fake of the service");
  if (!files(root, join(c.dir, "tests"), "**/*.test.ts").length) add("manifest", c.dir, "no tests/*.test.ts");
  const examples = files(root, join(c.dir, "examples"), "**/*.json");
  if (!examples.length) add("manifest", c.dir, "no examples/*.json workflow");
  for (const e of examples) {
    const text = readFileSync(join(root, e), "utf8");
    try {
      JSON.parse(text);
    } catch {
      add("manifest", e, "not JSON");
    }
    if (!ids.some((id) => text.includes(`"${id}"`))) add("manifest", e, "uses none of the connector's nodes");
  }
}

const AUTH_TYPES = ["oauth2", "key", "none"];
const AUTH_KEYS = ["type", "authorizeUrl", "tokenUrl", "scopes", "scopeSeparator", "pkce", "refresh", "expiresIn", "clientAuth", "authorizeParams", "tokenParams", "fields", "values", "exchange", "renew", "choose"];
const TEST_KEYS = ["node", "inputs", "passes", "ask", "cost", "why", "none"];
// Signed in to by OAuth, with no "auth" checked against the service's own documentation: Reddit's could not be read from here
// (Plane CAT-105). A new connector never goes here: it says its auth.
export const AUTH_PENDING = new Set(["reddit"]);
const isMap = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const words = (v: unknown) => typeof v === "string" && v.trim() !== "";

// STANDARD.md, "How it signs in, and how to test it".
function checkAuth(c: Found, add: (r: Rule, at: string, m: string) => void) {
  const m = c.manifest;
  if (!m) return;
  const say = (message: string) => add("auth", join(c.dir, "connector.json"), message);
  if (m.auth !== undefined || !AUTH_PENDING.has(m.name)) authProblems(m, c).forEach((p) => say(`auth: ${p}`));
  testProblems(m, c).forEach((p) => say(`test: ${p}`));
}

function authProblems(m: any, c: Found): string[] {
  const a = m.auth;
  if (!isMap(a) || !AUTH_TYPES.includes(a.type)) return [`say how the service signs an app in: { "type": ${AUTH_TYPES.map((t) => `"${t}"`).join(" | ")} }`];
  const out = Object.keys(a).filter((k) => !AUTH_KEYS.includes(k)).map((k) => `unknown key "${k}"`);
  if (a.type !== "oauth2") return Object.keys(a).length > 1 ? [...out, `"${a.type}" takes no other key`] : out;
  for (const k of ["authorizeUrl", "tokenUrl"]) if (!/^https:\/\//.test(a[k] ?? "")) out.push(`${k} must be the service's https address`);
  if (typeof a.pkce !== "boolean") out.push("pkce must say true or false");
  if (!["rotates", "keeps", "none"].includes(a.refresh)) out.push('refresh must be "rotates" (each renewal gives a new refresh token), "keeps" or "none" (the service has none)');
  for (const k of ["exchange", "renew"]) {
    if (a[k] === undefined) continue;
    const { url, params, ...rest } = isMap(a[k]) ? a[k] : ({} as any);
    if (!/^https:\/\//.test(url ?? "") || !isMap(params) || !Object.values(params).includes("{accessToken}") || Object.keys(rest).length)
      out.push(`${k} is { "url": "https://..", "params": {..} }, one of its params "{accessToken}"`);
  }
  if (a.renew && a.refresh !== "none") out.push('"renew" is for a service with no refresh token: "refresh": "none"');
  const chosen = Object.values<any>(a.fields ?? {}).some((path) => String(path).startsWith("chosen."));
  if (a.choose === undefined ? chosen : !chosen || !/^https:\/\//.test(a.choose?.url ?? "") || !words(a.choose?.label))
    out.push('"choose" is { "url": "https://..", "items"?, "label" }, with a field that reads "chosen.<path>"');
  if (a.expiresIn !== undefined && !(Number.isInteger(a.expiresIn) && a.expiresIn > 0)) out.push("expiresIn is a number of seconds");
  if (a.clientAuth !== undefined && !["body", "basic"].includes(a.clientAuth)) out.push('clientAuth is "body" or "basic"');
  const fields = Object.values<any>(m.connections ?? {})[0]?.fields ?? {};
  for (const f of Object.keys({ ...(a.fields ?? { accessToken: "access_token" }), ...a.values })) if (!(f in fields)) out.push(`the connection has no field "${f}": map its own ones in "fields"`);
  if (!isMap(a.scopes)) return [...out, 'scopes must name the scopes of each node ("*": of every one)'];
  for (const [id, scopes] of Object.entries(a.scopes)) {
    if (!isStrings(scopes)) out.push(`the scopes of ${id} must be a list ([] when it needs none, or its input decides)`);
    if (id !== "*" && !c.contracts.some((x) => x.contract.id === id)) out.push(`scopes of ${id}, which is not one of its nodes`);
  }
  if (!a.scopes["*"])
    for (const { contract: k } of c.contracts)
      if (!a.scopes[k.id] && !/\/(verify|confirm)-webhook@/.test(k.id)) out.push(`no scopes for ${k.id}`);
  return out;
}

function testProblems(m: any, c: Found): string[] {
  const t = m.test;
  if (!isMap(t)) return ['name the cheapest read that proves the connection works: { "node", "inputs" }, or { "none": "<why no node can>" }'];
  const out = Object.keys(t).filter((k) => !TEST_KEYS.includes(k)).map((k) => `unknown key "${k}"`);
  if (t.node === undefined) return words(t.none) && Object.keys(t).length === 1 ? out : [...out, '"none" must say why, alone'];
  const k: any = c.contracts.find((x) => x.contract.id === t.node)?.contract;
  if (!k) return [...out, `${t.node} is not one of its nodes`];
  if (!Object.keys(k.connections ?? {}).length) out.push(`${t.node} uses no connection, so it proves nothing about one`);
  const changes = (k.effects ?? []).filter((e: string) => !e.endsWith(".read"));
  if (changes.length && !words(t.why)) out.push(`${t.node} has the effect ${changes.join(", ")}: a test only reads (or "why" says what makes this call harmless)`);
  if (!changes.length && t.why !== undefined) out.push('"why" is for a node with an effect');
  if (t.cost !== undefined && !words(t.cost)) out.push('"cost" says what one test spends');
  const ask = t.ask ?? [];
  if (!isMap(t.inputs) || !isStrings(ask)) return [...out, '"inputs" is an object and "ask" a list of input names'];
  const known = k.input?.properties ?? {};
  for (const name of [...Object.keys(t.inputs), ...ask]) if (!(name in known)) out.push(`${t.node} takes no input "${name}"`);
  for (const name of k.input?.required ?? []) if (!(name in t.inputs) && !ask.includes(name)) out.push(`${t.node} needs "${name}": give it in "inputs", or in "ask" when only the person knows it`);
  for (const [name, v] of Object.entries(t.inputs)) if (known[name] && !fitsSchema(known[name], v)) out.push(`"${name}" does not fit the input schema of ${t.node}`);
  for (const code of t.passes ?? []) {
    if (!k.errors?.includes(code)) out.push(`${t.node} never answers "${code}"`);
    if (!["not_found", "forbidden"].includes(code)) out.push(`"passes" takes only not_found and forbidden: "${code}" says nothing about the key`);
  }
  if (t.passes?.includes("forbidden") && m.auth?.type !== "oauth2") out.push('only an oauth2 account passes on "forbidden" (it lacks this scope); elsewhere it can be a wrong key');
  return out;
}

// The few keywords a test's literal inputs meet.
function fitsSchema(schema: any, v: unknown): boolean {
  const types = schema.type === undefined ? [] : [schema.type].flat();
  const is = (t: string) =>
    t === "array" ? Array.isArray(v) : t === "object" ? isMap(v) : t === "integer" ? Number.isInteger(v) : t === "null" ? v === null : typeof v === t;
  if (types.length && !types.some(is)) return false;
  if (schema.enum && !schema.enum.includes(v)) return false;
  if (typeof v === "string" && ((schema.pattern && !new RegExp(schema.pattern).test(v)) || v.length < (schema.minLength ?? 0) || v.length > (schema.maxLength ?? Infinity))) return false;
  return typeof v !== "number" || (v >= (schema.minimum ?? -Infinity) && v <= (schema.maximum ?? Infinity));
}

function checkContract(root: string, c: Found, file: string, k: any, add: (r: Rule, at: string, m: string) => void) {
  const [, major, conn, node, base] = /nodes\/v(\d+)\/([^/]+)\/([^/]+)\/([^/]+)\.contract\.json$/.exec(file) ?? [];
  if (base !== node || conn !== c.name || k.id !== `${conn}/${node}@${major}`)
    add("contract", file, `id must be "${c.name}/${node}@${major}" at nodes/v${major}/${c.name}/${node}/${node}.contract.json`);
  if (!existsSync(join(root, dirname(file), `${node}.ts`))) add("contract", file, `no handler ${node}.ts next to it`);
  if (!k.output || !closed(k.output)) add("contract", file, 'output is not closed: every object needs "additionalProperties": false');
  if (!isStrings(k.errors)) add("contract", file, 'no "errors": list the business error codes it throws');
  if (!isStrings(k.effects)) add("contract", file, 'no "effects": list what it changes outside its output');
  // Nothing was done, so a durable run may try again (blokctl retries a declared error only when it is listed here).
  const passing = (isStrings(k.errors) ? k.errors : []).filter((e: string) => /_(unreachable|rate_limited|overloaded)$/.test(e));
  const retryable = k.retryable ?? [];
  if (!isStrings(retryable)) add("contract", file, '"retryable" must be a list of error codes');
  else {
    for (const e of retryable) if (!k.errors?.includes(e)) add("contract", file, `retryable "${e}" is not one of its errors`);
    for (const e of passing) if (!retryable.includes(e)) add("contract", file, `"${e}" means nothing was done: list it in "retryable"`);
  }
}

// A file that makes its own errors and writes a service's wait in one ("retry after ${..} s") hands it to BLOK too,
// as the error's retryAfterMs: without it the run tries again on its own backoff and gives up while the service
// still refuses (BLOK-262).
const WAIT_HIDDEN = 'tells "retry after N s" only in the message: its fail() must set retryAfterMs (STANDARD.md, Errors)';
const hidesWait = (text: string) => /const fail = /.test(text) && /retry after \$\{/.test(text) && !text.includes("retryAfterMs");

// An AbortSignal.timeout's error has the number 23 for a code, which tells nobody that the time ran out (CAT-61).
const TIMEOUT_NUMBERED = 'writes e.code ?? e.name, "23" on a timeout: e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name';
const numbersTimeout = (text: string) => text.split("\n").some((l) => /\be\?\.code \?\? e\?\.name/.test(l) && !l.includes('"TimeoutError"'));

function checkSources(root: string, c: Found, add: (r: Rule, at: string, m: string) => void) {
  const pkgPath = join(root, c.dir, "package.json");
  const pkg = existsSync(pkgPath) ? readJson(pkgPath) : {};
  for (const file of files(root, c.dir)) {
    const text = readFileSync(join(root, file), "utf8");
    const inNodes = file.startsWith(join(c.dir, "nodes") + "/");
    for (const [what, re] of SECRETS) if (re.test(text)) add("secret", file, `looks like ${what}`);
    if (inNodes && SECRET_LITERAL.test(text)) add("secret", file, "a long literal assigned to a secret-sounding name");
    if (!CODE.test(file)) continue;
    if (inNodes && ENV.test(text)) add("env", file, "reads the environment: take secrets from ctx.connections");
    if (inNodes && hidesWait(text)) add("standard", file, WAIT_HIDDEN);
    if (inNodes && numbersTimeout(text)) add("standard", file, TIMEOUT_NUMBERED);
    const deps = { ...pkg.dependencies, ...(inNodes ? {} : pkg.devDependencies) };
    for (const [, spec] of text.matchAll(IMPORT)) {
      const problem = importProblem(c.dir, file, spec!, inNodes, deps);
      if (problem) add("imports", file, `imports "${spec}": ${problem}`);
    }
  }
}

function importProblem(dir: string, file: string, spec: string, inNodes: boolean, deps: Record<string, string>) {
  if (spec.startsWith("/")) return "an absolute path";
  if (spec.startsWith(".")) {
    const to = normalize(join(dirname(file), spec));
    const own = (base: string) => !relative(base, to).startsWith("..");
    if (inNodes) return own(join(dir, "nodes")) ? null : "a node may import only files under its connector's nodes/ (it is ejected alone)";
    return own(dir) || own("kit") ? null : "outside its connector (only kit/ is shared)";
  }
  if (spec === "bun" || /^(?:node|bun):/.test(spec)) return null;
  if (spec.startsWith("@blok-catalog/")) return "another connector's package";
  const pkgName = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]!;
  return pkgName in deps ? null : `"${pkgName}" is not in its package.json ${inNodes ? "dependencies" : "(dev)dependencies"}`;
}

function checkNodePack(root: string, p: NodePack, add: (r: Rule, at: string, m: string) => void) {
  const at = join(p.dir, "node.json");
  const m = p.manifest;
  if (!m) return add("node", p.dir, "no node.json: publish it with blokctl node publish");
  const ids = p.contracts.map((c) => c.contract.id);
  if (!/^\d+$/.test(String(m.id ?? "").split("@")[1] ?? "") || m.name !== `${p.family}/${p.name}` || !String(m.id).startsWith(`${m.name}@`))
    add("node", at, `id must be "${p.family}/${p.name}@<major>" and name "${p.family}/${p.name}"`);
  if (!ids.length || ids.some((id) => id !== m.id)) add("node", at, `its folder must hold exactly the node ${m.id}: found ${JSON.stringify(ids)}`);
  const major = String(m.id ?? "").split("@")[1];
  if (typeof m.version !== "string" || m.version.split(".")[0] !== major || !/^\d+\.\d+\.\d+$/.test(m.version))
    add("node", at, `version must be <major>.x.y with major ${major}`);
  if (!isStrings(m.keywords) || !m.keywords.length) add("node", at, "keywords must be a non-empty list of words");
  for (const need of ["README.md", "CHANGELOG.md"]) if (!existsSync(join(root, p.dir, need))) add("node", p.dir, `no ${need}`);
  for (const { file, contract: k } of p.contracts) {
    const folder = dirname(file);
    if (!same(m.description, k.description)) add("node", at, "description must be the contract's");
    if (!k.output || !closed(k.output)) add("node", file, 'output is not closed: every object needs "additionalProperties": false');
    if (!isStrings(k.errors)) add("node", file, 'no "errors": list the business error codes it throws');
    if (!isStrings(k.effects)) add("node", file, 'no "effects": list what it changes outside its output');
    const code = files(root, folder).filter((f) => CODE.test(f) && !/\.test\./.test(f));
    if (!code.length) add("node", file, "no handler next to it");
    if (!existsSync(join(root, folder, `${p.name}.test.json`))) add("node", file, `no ${p.name}.test.json next to it: a catalog node is a tested node`);
    const listed = [...(m.files ?? [])].sort();
    const there = files(root, folder).map((f) => relative(folder, f));
    if (!same(listed, there)) add("node", at, `files must list its folder: ${JSON.stringify(there)}`);
  }
}

// A single node may import only files in its own folder and the packages node.json names.
function checkNodeSources(root: string, p: NodePack, add: (r: Rule, at: string, m: string) => void) {
  const deps = p.manifest?.dependencies ?? {};
  for (const file of files(root, p.dir)) {
    const text = readFileSync(join(root, file), "utf8");
    for (const [what, re] of SECRETS) if (re.test(text)) add("secret", file, `looks like ${what}`);
    if (!CODE.test(file)) continue;
    if (SECRET_LITERAL.test(text)) add("secret", file, "a long literal assigned to a secret-sounding name");
    if (ENV.test(text)) add("env", file, "reads the environment: take secrets from ctx.connections");
    if (hidesWait(text)) add("standard", file, WAIT_HIDDEN);
    if (numbersTimeout(text)) add("standard", file, TIMEOUT_NUMBERED);
    for (const [, spec] of text.matchAll(IMPORT)) {
      let problem: string | null = null;
      if (spec!.startsWith("/")) problem = "an absolute path";
      else if (spec!.startsWith(".")) {
        const to = normalize(join(dirname(file), spec!));
        problem = relative(dirname(file), to).startsWith("..") ? "outside the node's folder (it is ejected alone)" : null;
      } else if (spec !== "bun" && !/^(?:node|bun):/.test(spec!)) {
        const pkgName = spec!.startsWith("@") ? spec!.split("/").slice(0, 2).join("/") : spec!.split("/")[0]!;
        problem = pkgName in deps ? null : `"${pkgName}" is not in node.json dependencies`;
      }
      if (problem) add("imports", file, `imports "${spec}": ${problem}`);
    }
  }
}

const BLOCKS = new Set(["@blok/auth", "@blok/billing", "@blok/notifications", "@blok/storage", "@blok/queue", "@blok/mail", "@blok/webhooks", "@blok/teams", "@blok/ledger", "@blok/audit", "@blok/flags", "@blok/privacy", "@blok/approvals", "@blok/agent"]);

function checkRecipe(root: string, r: Recipe, connectors: Set<string>, add: (r: Rule, at: string, m: string) => void) {
  const at = join(r.dir, "recipe.json");
  const m = r.manifest;
  if (!m) return add("recipe", r.dir, "no recipe.json: the folder is not a recipe");
  if (m.name !== r.name) add("recipe", at, `name must be its folder: "${r.name}"`);
  for (const k of ["version", "description"]) if (typeof m[k] !== "string" || !m[k]) add("recipe", at, `no ${k}`);
  const short = (t: unknown) => typeof t === "string" && t.trim() === t && t.length > 0 && t.length <= 30;
  if (!short(m.title)) add("recipe", at, "title must be a short name of at most 30 characters, in English: Studio shows it on the recipe's card");
  for (const [lang, t] of Object.entries(m.titles ?? {}))
    if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(lang) || !short(t)) add("recipe", at, `titles.${lang} must be the title in that language (such as pt-BR), of at most 30 characters`);
  if (!isStrings(m.keywords) || !m.keywords.length) add("recipe", at, "keywords must be a non-empty list of words");
  for (const k of ["connectors", "blocks", "setup"]) if (m[k] !== undefined && !isStrings(m[k])) add("recipe", at, `${k} must be a list of strings`);
  for (const c of m.connectors ?? []) if (!connectors.has(c)) add("recipe", at, `needs connector "${c}", which the catalog does not have`);
  for (const b of m.blocks ?? []) if (!BLOCKS.has(b)) add("recipe", at, `needs block "${b}", which is not an official @blok block`);
  const allowed = new Set(["recipe.json", "README.md", "tests", ...RECIPE_PARTS]);
  for (const entry of readdirSync(join(root, r.dir)))
    if (!allowed.has(entry)) add("recipe", join(r.dir, entry), "a recipe holds only recipe.json, README.md, tests/ and app files");
  for (const need of ["README.md", "tests"]) if (!existsSync(join(root, r.dir, need))) add("recipe", r.dir, `no ${need}`);
  for (const file of files(root, r.dir, "workflows/**/*.json")) {
    const depth = file.split("/").length - r.dir.split("/").length - 1;
    const want = `${"../".repeat(depth)}.blok/project-workflow.schema.json`;
    if (readJson(join(root, file)).$schema !== want) add("recipe", file, `$schema must be "${want}"`);
  }
  for (const file of files(root, r.dir, "migrations/*"))
    if (/^\d/.test(file.split("/").pop() ?? "")) add("recipe", file, "name a migration without a number: blokctl add recipe numbers it after the app's");
}

// ---- the catalog node standard v1 (STANDARD.md)
export const COMMON_ERRORS = [
  "invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded",
  "rate_limited", "upstream_unavailable", "timeout", "invalid_signature",
];
const MUST_RETRY = ["rate_limited", "upstream_unavailable"];
// A prefixed code that only renames a common one.
const RENAMED = /_(refused|unreachable|rate_limited|unauthorized|not_found|overloaded|forbidden|conflict|timeout|bad_signature)$/;
const propsOf = (schema: any): string[] => Object.keys(schema?.properties ?? {});
const requiredOf = (schema: any): string[] => (Array.isArray(schema?.required) ? schema.required : []);

export function interfacePath(id: string) {
  const m = /^([a-z0-9-]+)\/([a-z0-9-]+)@(\d+)$/.exec(id);
  return m ? join("interfaces", m[1]!, `${m[2]}@${m[3]}.json`) : null;
}

// Nodes that need no nothingDone or cannot have one, each with its reason: part of the work may be done when they
// raise rate_limited, or a second start looks at the service before it acts.
const NOT_NOTHING_DONE: Record<string, string> = {
  "google-docs/create-document@1": "the text is a second call: the document already exists",
  "mailchimp/create-campaign@1": "the text is a second call: the campaign already exists",
  "trello/add-checklist@1": "its items are later calls: the checklist already exists",
  "melhorenvio/buy-label@1": "the checkout is a second call: the label is already in the cart",
  "nfeio/issue-nfse@1": "a second start looks the invoice up by its external id first",
  "focusnfe/issue-nfe@1": "a second start reads the note by its ref first and sends it when there is none",
  "focusnfe/issue-nfse@1": "a second start reads the note by its ref first and sends it when there is none",
};
// Errors that never say whether the service acted.
const UNKNOWN_OUTCOME = ["timeout", "upstream_unavailable"];

// A node that answers `maybe_sent` on a second start would answer it after a plain 429 too, and never send (BLOK-259).
function checkNothingDone(file: string, k: any, retryable: string[], add: (r: Rule, at: string, m: string) => void) {
  const nothing = k.nothingDone ?? [];
  if (!isStrings(nothing)) return add("standard", file, '"nothingDone" must be a list of error codes');
  for (const e of nothing) {
    if (!retryable.includes(e)) add("standard", file, `nothingDone "${e}" is not in "retryable"`);
    if (UNKNOWN_OUTCOME.includes(e)) add("standard", file, `nothingDone "${e}": the service may have acted`);
  }
  const maybe = JSON.stringify(k.output ?? {}).includes('"maybe_');
  const effects = isStrings(k.effects) && k.effects.length > 0;
  if (effects && maybe && retryable.includes("rate_limited") && !nothing.includes("rate_limited") && !(k.id in NOT_NOTHING_DONE))
    add("standard", file, 'answers "maybe_*" on a second start: list "rate_limited" in "nothingDone", or its reason in NOT_NOTHING_DONE (scripts/checks.ts)');
}

function checkErrors(prefix: string | null, file: string, k: any, add: (r: Rule, at: string, m: string) => void) {
  const errors: string[] = isStrings(k.errors) ? k.errors : [];
  for (const e of errors) {
    if (COMMON_ERRORS.includes(e)) continue;
    // A connector's own code carries its name; a single node's own code (empty_slug) is its business error.
    if (prefix && !e.startsWith(`${prefix}_`))
      add("standard", file, `error "${e}" is neither a common code (STANDARD.md) nor prefixed "${prefix}_"`);
    else if (RENAMED.test(e) || /^(refused|unreachable|overloaded|bad_signature)$/.test(e)) add("standard", file, `error "${e}" renames a common code: use the common one`);
  }
  const retryable: string[] = isStrings(k.retryable) ? k.retryable : [];
  for (const e of MUST_RETRY) if (errors.includes(e) && !retryable.includes(e)) add("standard", file, `"${e}" must be in "retryable"`);
  checkNothingDone(file, k, retryable, add);
}

// JSON Schema keywords the BLOK host does not check: a contract using one promises what nothing enforces.
const UNCHECKED = ["const", "if", "then", "else", "dependentRequired", "dependentSchemas", "patternProperties", "$defs", "unevaluatedProperties"];
function checkKeywords(file: string, k: any, add: (r: Rule, at: string, m: string) => void) {
  const seen = new Set<string>();
  const walk = (v: any) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    for (const [key, val] of Object.entries(v)) {
      if (UNCHECKED.includes(key)) seen.add(key);
      // "properties" holds field names, not keywords: walk only their schemas.
      if (key === "properties" && val && typeof val === "object") Object.values(val).forEach(walk);
      else walk(val);
    }
  };
  walk([k.input, k.output]);
  for (const key of seen) add("standard", file, `uses "${key}", which BLOK does not check (use "enum": [value] for a const)`);
}

function checkImplements(root: string, file: string, k: any, add: (r: Rule, at: string, m: string) => void) {
  if (k.implements === undefined) return;
  const path = typeof k.implements === "string" ? interfacePath(k.implements) : null;
  if (!path || !existsSync(join(root, path)))
    return add("standard", file, `implements "${k.implements}": no interface at ${path ?? "interfaces/<family>/<verb>@<major>.json"}`);
  const i = readJson(join(root, path));
  const accepts = propsOf(k.input);
  for (const f of requiredOf(i.input)) if (!accepts.includes(f)) add("standard", file, `implements ${k.implements}: input does not take "${f}"`);
  const offered = propsOf(i.input);
  for (const f of requiredOf(k.input))
    if (!offered.includes(f)) add("standard", file, `implements ${k.implements}: requires input "${f}", which the interface does not have`);
  const answers = requiredOf(k.output);
  for (const f of requiredOf(i.output))
    if (!answers.includes(f)) add("standard", file, `implements ${k.implements}: output must require "${f}"`);
}

function checkCases(root: string, file: string, k: any, add: (r: Rule, at: string, m: string) => void) {
  const path = file.replace(/\.contract\.json$/, ".test.json");
  if (!existsSync(join(root, path))) return add("standard", file, `no ${path.split("/").pop()} beside it`);
  let t: any;
  try {
    t = readJson(join(root, path));
  } catch {
    return add("standard", path, "not JSON");
  }
  if (t.node !== k.id) add("standard", path, `"node" must be "${k.id}"`);
  if (!Array.isArray(t.cases) || !t.cases.length) return add("standard", path, "no cases");
  for (const c of t.cases) {
    const code = c?.expect?.error;
    if (code !== undefined && !(k.errors ?? []).includes(code)) add("standard", path, `case "${c.name}" expects "${code}", not one of its errors`);
    if (!c?.expect || (c.expect.output === undefined && code === undefined)) add("standard", path, `case "${c?.name}" expects nothing`);
  }
}

function checkStandard(root: string, c: Found, add: (r: Rule, at: string, m: string) => void) {
  const prefix = c.name.replace(/-/g, "_");
  for (const { file, contract } of c.contracts) {
    checkErrors(prefix, file, contract, add);
    checkKeywords(file, contract, add);
    checkImplements(root, file, contract, add);
    checkCases(root, file, contract, add);
  }
  const readme = join(root, c.dir, "README.md");
  if (!existsSync(readme)) return;
  const text = readFileSync(readme, "utf8");
  for (const { contract } of c.contracts)
    if (!text.includes(contract.id)) add("standard", join(c.dir, "README.md"), `does not name ${contract.id}`);
  if (!/```json/.test(text)) add("standard", join(c.dir, "README.md"), "no example step (a ```json block)");
  if (!/^## Changelog/m.test(text)) add("standard", join(c.dir, "README.md"), "no ## Changelog section");
}

function checkInterfaces(root: string, add: (r: Rule, at: string, m: string) => void) {
  for (const f of files(root, "interfaces", "**/*.json")) {
    let i: any;
    try {
      i = readJson(join(root, f));
    } catch {
      add("standard", f, "not JSON");
      continue;
    }
    if (interfacePath(String(i.id)) !== f) add("standard", f, `id "${i.id}" must match its path`);
    if (!i.input || !i.output) add("standard", f, "an interface has input and output schemas");
    for (const e of i.errors ?? []) if (!COMMON_ERRORS.includes(e)) add("standard", f, `error "${e}" is not a common code`);
  }
}

export function checkCatalog(root: string): Problem[] {
  const problems: Problem[] = [];
  const add = (rule: Rule, at: string, message: string) => void problems.push({ rule, at, message });
  let found: Found[];
  try {
    found = findConnectors(root);
  } catch (e) {
    return [{ rule: "manifest", at: "connectors", message: `cannot read: ${(e as Error).message}` }];
  }
  for (const c of found) {
    checkManifest(root, c, add);
    checkAuth(c, add);
    for (const { file, contract } of c.contracts) checkContract(root, c, file, contract, add);
    checkSources(root, c, add);
    checkStandard(root, c, add);
  }
  checkInterfaces(root, add);
  const names = new Set(found.map((c) => c.manifest?.name).filter(Boolean));
  for (const r of findRecipes(root)) checkRecipe(root, r, names, add);
  for (const p of findNodes(root)) {
    for (const { file, contract } of p.contracts) {
      checkErrors(null, file, contract, add);
      checkKeywords(file, contract, add);
      checkImplements(root, file, contract, add);
    }
    checkNodePack(root, p, add);
    checkNodeSources(root, p, add);
  }
  const indexPath = join(root, "index.json");
  for (const { file, from } of findCopies(root))
    if (readFileSync(join(root, file), "utf8") !== readFileSync(join(root, from), "utf8")) add("standard", file, `is not the same as ${from}: change that one and run bun run index`);
  const index = buildIndex(root);
  if (!existsSync(indexPath) || readFileSync(indexPath, "utf8") !== index)
    add("index", "index.json", "out of date: run bun run index");
  const mdPath = join(root, "NODES.md");
  if (!existsSync(mdPath) || readFileSync(mdPath, "utf8") !== buildNodesMd(index))
    add("index", "NODES.md", "out of date: run bun run index");
  return problems;
}
