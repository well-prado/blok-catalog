// Red before green for every catalog rule: each test breaks one rule in a fixture catalog (the echo connector below,
// never the live one, so a broken live catalog turns only its own rule red) and sees that rule, and only it, go red.
// The last test adds the echo folder to a copy of the live catalog and sees no other file change.
import { afterAll, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkCatalog } from "./checks";
import { buildIndex, buildNodesMd } from "./index";

const ROOT = join(import.meta.dir, "..");
const ECHO = "connectors/utility/echo";
const HANDLER = `${ECHO}/nodes/v1/echo/say/say.ts`;
const CONTRACT = `${ECHO}/nodes/v1/echo/say/say.contract.json`;
const ECHO_FILES: Record<string, unknown> = {
  "connector.json": {
    name: "echo",
    version: "0.1.0",
    category: "utility",
    description: "Answers the text it is given (a fixture).",
    keywords: ["echo"],
    nodes: ["echo/say@1"],
    connections: { echo: { provider: "echo", fields: { apiKey: "The key (secret)." } } },
    dependencies: {},
    auth: { type: "key" },
    test: { node: "echo/say@1", inputs: { text: "hi" } },
  },
  "package.json": { name: "@blok-catalog/echo", private: true, type: "module", dependencies: {} },
  "README.md": "# echo\n\n`echo/say@1`:\n\n```json\n{ \"name\": \"say\", \"node\": \"echo/say@1\", \"inputs\": { \"text\": \"hi\" } }\n```\n\n## Changelog\n\n- 0.1.0: first.\n",
  "nodes/v1/echo/say/say.test.json": { node: "echo/say@1", cases: [{ name: "says it", input: { text: "hi" }, expect: { output: { text: "hi" } } }] },
  "nodes/v1/echo/say/say.contract.json": {
    id: "echo/say@1",
    description: "Answers the text.",
    input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    output: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
    errors: [],
    effects: [],
    connections: { echo: { provider: "echo" } },
  },
  "nodes/v1/echo/say/say.ts": "export default async function execute(input: { text: string }) {\n  return { text: input.text };\n}\n",
  "fake/server.ts":
    'import { startFakeHttp } from "../../../../kit/fake-http";\nexport const startFakeEcho = () => startFakeHttp((r) => Response.json(r.body));\n',
  "tests/say.test.ts":
    'import { expect, test } from "bun:test";\nimport execute from "../nodes/v1/echo/say/say";\ntest("echo says it", async () => expect(await execute({ text: "hi" })).toEqual({ text: "hi" }));\n',
  "examples/echo.json": {
    name: "Echo",
    version: "1.0.0",
    trigger: { http: { method: "POST", path: "/echo" } },
    steps: [{ name: "say", node: "echo/say@1", inputs: { text: "${request.body.text}" } }],
  },
};

const PING = "recipes/ping";
const PING_FILES: Record<string, unknown> = {
  "recipe.json": { name: "ping", version: "1.0.0", title: "Ping", titles: { "pt-BR": "Pingar" }, description: "Echoes a ping (a fixture).", keywords: ["ping"], connectors: ["echo"], blocks: ["@blok/auth"] },
  "README.md": "# ping\n",
  "tests/ping.test.ts": "// a fixture\n",
  "workflows/v1/ping/ping.json": { $schema: "../../../.blok/project-workflow.schema.json", name: "Ping", steps: [] },
};

const temps: string[] = [];
afterAll(() => temps.forEach((dir) => rmSync(dir, { recursive: true, force: true })), 60_000); // copies of the whole catalog: slow on a busy disk
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "blok-catalog-"));
  temps.push(dir);
  return dir;
};
const addEcho = (dir: string) => {
  const files = [...Object.entries(ECHO_FILES).map(([f, c]) => [join(ECHO, f), c] as const), ...Object.entries(PING_FILES).map(([f, c]) => [join(PING, f), c] as const)];
  for (const [file, content] of files) {
    const path = join(dir, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  }
};
const reindex = (dir: string) => {
  const index = buildIndex(dir);
  writeFileSync(join(dir, "index.json"), index);
  writeFileSync(join(dir, "NODES.md"), buildNodesMd(index));
};
// A catalog holding only the echo connector, the ping recipe that uses it, and its index.
const fixture = () => {
  const dir = tempDir();
  addEcho(dir);
  reindex(dir);
  return dir;
};
const edit = (dir: string, file: string, change: (text: string) => string) =>
  writeFileSync(join(dir, file), change(readFileSync(join(dir, file), "utf8")));
const editJson = (dir: string, file: string, change: (json: any) => void) =>
  edit(dir, file, (text) => {
    const json = JSON.parse(text);
    change(json);
    return JSON.stringify(json, null, 2);
  });
const rulesRed = (dir: string): string[] => [...new Set(checkCatalog(dir).map((p) => p.rule))].sort();

test("the fixture breaks no rule", () => {
  expect(checkCatalog(fixture())).toEqual([]);
});

// "title" and "icon" are optional, and Studio reads them from the index.
test("the index carries a node's title and icon, and an icon is a name", () => {
  const dir = fixture();
  editJson(dir, CONTRACT, (c) => Object.assign(c, { title: "Say it", icon: "echo" }));
  editJson(dir, `${ECHO}/connector.json`, (m) => (m.icon = "echo"));
  reindex(dir);
  expect(checkCatalog(dir)).toEqual([]);
  const [echo] = JSON.parse(buildIndex(dir)).connectors;
  expect([echo.icon, echo.nodes[0].title, echo.nodes[0].icon]).toEqual(["echo", "Say it", "echo"]);
  editJson(dir, `${ECHO}/connector.json`, (m) => (m.icon = "Echo logo.svg"));
  reindex(dir);
  expect(rulesRed(dir)).toEqual(["manifest"]);
});

// Each broken contract is reindexed, as its author would, so only the contract rule can catch it.
describe("contract", () => {
  test.each([
    ["an open output", (c: any) => delete c.output.additionalProperties, ["contract"]],
    ["an open object inside the output", (c: any) => (c.output.properties.meta = { type: "object", properties: {} }), ["contract"]],
    ["no errors", (c: any) => delete c.errors, ["contract"]],
    ["no effects", (c: any) => delete c.effects, ["contract"]],
    // echo_unreachable also renames upstream_unavailable, which the standard refuses.
    ["an outage error that is not retryable", (c: any) => (c.errors = ["echo_unreachable"]), ["contract", "standard"]],
    ["a retryable code it does not declare", (c: any) => (c.retryable = ["echo_down"]), ["contract"]],
    // The example, connector.json's test and the test.json name the old id, so the auth, manifest and standard rules see it too.
    ["an id that is not its folder", (c: any) => (c.id = "echo/shout@1"), ["auth", "contract", "manifest", "standard"]],
  ])("%s is red", (_, change, red) => {
    const dir = fixture();
    editJson(dir, CONTRACT, change);
    editJson(dir, `${ECHO}/connector.json`, (m) => (m.nodes = [JSON.parse(readFileSync(join(dir, CONTRACT), "utf8")).id]));
    reindex(dir);
    expect(rulesRed(dir)).toEqual(red);
  });
});

// connector.json's "auth" and "test": how the service signs an app in, and the read that proves a connection.
describe("auth", () => {
  const oauth = {
    type: "oauth2", authorizeUrl: "https://echo.example/authorize", tokenUrl: "https://echo.example/token", pkce: true,
    refresh: "rotates", expiresIn: 3600, fields: { apiKey: "access_token" }, scopes: { "echo/say@1": ["say"] },
  };
  const red = (change: (m: any) => void, contract?: (c: any) => void) => {
    const dir = fixture();
    editJson(dir, `${ECHO}/connector.json`, change);
    if (contract) editJson(dir, CONTRACT, contract);
    reindex(dir);
    return checkCatalog(dir);
  };
  test("an oauth2 account, and a test that passes on an answer only a good key gets, are green", () => {
    const found = red(
      (m) => ((m.auth = oauth), (m.test.passes = ["not_found", "forbidden"])),
      (c) => (c.errors = ["not_found", "forbidden"]),
    );
    expect(found).toEqual([]);
  });
  test("a connector no node can test says why", () => {
    expect(red((m) => (m.test = { none: "Every node sends." }))).toEqual([]);
  });
  test("an input only the person knows goes in ask", () => {
    expect(red((m) => (m.test = { node: "echo/say@1", inputs: {}, ask: ["text"] }))).toEqual([]);
  });
  test.each<[string, (m: any) => void, string]>([
    ["a new connector with no auth", (m) => delete m.auth, "auth: say how"],
    ["a new connector with no test", (m) => delete m.test, "test: name the cheapest read"],
    ["an unknown way to sign in", (m) => (m.auth = { type: "magic" }), "auth: say how"],
    ["a key with an address", (m) => (m.auth = { type: "key", tokenUrl: "https://x.example" }), '"key" takes no other key'],
    ["a misspelled key", (m) => (m.auth = { ...oauth, refreshes: "keeps" }), 'unknown key "refreshes"'],
    ["a token address that is not https", (m) => (m.auth = { ...oauth, tokenUrl: "http://echo.example/token" }), "tokenUrl must be"],
    ["no word on the refresh token", (m) => (m.auth = { ...oauth, refresh: undefined }), "refresh must be"],
    ["a renewal that sends no token", (m) => (m.auth = { ...oauth, refresh: "none", renew: { url: "https://echo.example/renew", params: {} } }), "renew is {"],
    ["a renewal beside a refresh token", (m) => (m.auth = { ...oauth, renew: { url: "https://echo.example/renew", params: { t: "{accessToken}" } } }), '"refresh": "none"'],
    ["a choice nothing reads", (m) => (m.auth = { ...oauth, choose: { url: "https://echo.example/list", label: "name" } }), '"choose" is {'],
    ["a value for a field the connection does not have", (m) => (m.auth = { ...oauth, values: { nope: "x" } }), 'no field "nope"'],
    ["a token for a field the connection does not have", (m) => (m.auth = { ...oauth, fields: undefined }), 'no field "accessToken"'],
    ["a node without scopes", (m) => (m.auth = { ...oauth, scopes: {} }), "no scopes for echo/say@1"],
    ["scopes of a node it does not have", (m) => (m.auth = { ...oauth, scopes: { "*": ["a"], "echo/shout@1": ["b"] } }), "scopes of echo/shout@1"],
    ["a test with a node of another", (m) => (m.test.node = "echo/shout@1"), "echo/shout@1 is not one of its nodes"],
    ["a test without a required input", (m) => (m.test.inputs = {}), 'needs "text"'],
    ["a test with an input the node does not take", (m) => (m.test.inputs.loud = true), 'takes no input "loud"'],
    ["a test with an input of the wrong type", (m) => (m.test.inputs.text = 7), '"text" does not fit'],
    ["a test that passes on an error the node never answers", (m) => (m.test.passes = ["not_found"]), 'never answers "not_found"'],
    ["none without a reason", (m) => (m.test = { none: "" }), '"none" must say why'],
  ])("%s is red", (_, change, message) => {
    const found = red(change);
    expect(found.map((p) => p.rule)).toEqual(found.map(() => "auth"));
    expect(found.map((p) => p.message).join("\n")).toContain(message);
  });
  test.each<[string, (m: any) => void, (c: any) => void, string]>([
    ["a test that sends", () => {}, (c) => (c.effects = ["echo.send"]), "a test only reads"],
    ["a node that uses no connection", () => {}, (c) => delete c.connections, "uses no connection"],
    ["passing on what a wrong key could cause", (m) => (m.test.passes = ["invalid_input"]), (c) => (c.errors = ["invalid_input"]), "says nothing about the key"],
    ["a key that passes on forbidden", (m) => (m.test.passes = ["forbidden"]), (c) => (c.errors = ["forbidden"]), "can be a wrong key"],
  ])("%s is red", (_, change, contract, message) => {
    const found = red(change, contract);
    expect(found.map((p) => p.rule)).toEqual(["auth"]);
    expect(found[0]!.message).toContain(message);
  });
});

// STANDARD.md: each broken rule turns only the standard rule red.
const SHOUT_IFACE = "interfaces/echo/shout@1.json";
const iface = {
  id: "echo/shout@1",
  input: { type: "object", properties: { text: { type: "string" }, loud: { type: "boolean" } }, required: ["text"] },
  output: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
  errors: ["rate_limited"],
};
describe("standard", () => {
  const withIface = () => {
    const dir = fixture();
    mkdirSync(join(dir, "interfaces/echo"), { recursive: true });
    writeFileSync(join(dir, SHOUT_IFACE), JSON.stringify(iface));
    return dir;
  };
  test("a node that implements its interface is green", () => {
    const dir = withIface();
    editJson(dir, CONTRACT, (c) => (c.implements = "echo/shout@1"));
    reindex(dir);
    expect(checkCatalog(dir)).toEqual([]);
  });
  test("common and prefixed errors are green", () => {
    const dir = fixture();
    editJson(dir, CONTRACT, (c) => {
      c.errors = ["invalid_input", "rate_limited", "upstream_unavailable", "echo_too_loud"];
      c.retryable = ["rate_limited", "upstream_unavailable"];
    });
    reindex(dir);
    expect(checkCatalog(dir)).toEqual([]);
  });
  test.each([
    ["an error that is neither common nor prefixed", (c: any) => (c.errors = ["went_wrong"])],
    ["a prefixed error renaming a common one", (c: any) => ((c.errors = ["echo_refused"]))],
    ["rate_limited not retryable", (c: any) => (c.errors = ["rate_limited"])],
    ["a maybe_ answer after a plain 429", (c: any) => {
      c.errors = c.retryable = ["rate_limited"];
      c.effects = ["echo.send"];
      c.output.properties.status = { enum: ["sent", "maybe_sent"] };
    }],
    ["nothingDone for an error it does not retry", (c: any) => {
      c.errors = ["conflict"];
      c.nothingDone = ["conflict"];
    }],
    ["nothingDone for an outage", (c: any) => (c.errors = c.retryable = c.nothingDone = ["upstream_unavailable"])],
    ["a const BLOK would not check", (c: any) => (c.input.properties.text = { const: "hi" })],
    ["implements an interface that does not exist", (c: any) => (c.implements = "echo/whisper@1")],
    ["implements without taking a required input", (c: any) => {
      c.implements = "echo/shout@1";
      c.input.properties = { words: { type: "string" } };
      c.input.required = ["words"];
    }],
    ["implements without answering a required output", (c: any) => {
      c.implements = "echo/shout@1";
      c.output.required = [];
    }],
  ])("%s is red", (_, change) => {
    const dir = withIface();
    editJson(dir, `${ECHO}/connector.json`, (m) => (m.test = { none: "These change the only node." }));
    editJson(dir, CONTRACT, change);
    reindex(dir);
    expect(rulesRed(dir)).toEqual(["standard"]);
  });
  test.each([
    ["no test.json", (dir: string) => rmSync(join(dir, ECHO, "nodes/v1/echo/say/say.test.json"))],
    ["a case expecting an undeclared error", (dir: string) =>
      editJson(dir, `${ECHO}/nodes/v1/echo/say/say.test.json`, (t) => (t.cases[0].expect = { error: "nope" }))],
    ["a README without the node", (dir: string) => edit(dir, `${ECHO}/README.md`, (t) => t.replaceAll("echo/say@1", "x"))],
    ["a README without a changelog", (dir: string) => edit(dir, `${ECHO}/README.md`, (t) => t.replace("## Changelog", "## Notes"))],
    ["an interface whose id is not its path", (dir: string) =>
      writeFileSync(join(dir, SHOUT_IFACE), JSON.stringify({ ...iface, id: "echo/yell@1" }))],
  ])("%s is red", (_, change) => {
    const dir = withIface();
    change(dir);
    expect(rulesRed(dir)).toEqual(["standard"]);
  });
});

test.each([
  ["process.env", "const token = process.env.ECHO_TOKEN;"],
  ["Bun.env", "const token = Bun.env.ECHO_TOKEN;"],
  ["process['env']", "const token = process['env'].ECHO_TOKEN;"],
])("env: a handler reading %s is red", (_, line) => {
  const dir = fixture();
  edit(dir, HANDLER, (text) => `${text}\n${line}\n`);
  expect(rulesRed(dir)).toEqual(["env"]);
});

test("standard: a handler that tells the wait only in its message is red", () => {
  const dir = fixture();
  const fail = "const fail = (code: string, message: string) => Object.assign(new Error(message), { code });";
  const raise = "export const busy = (s: number) => fail(\"rate_limited\", `slow down (retry after ${s} s)`);";
  edit(dir, HANDLER, (text) => `${text}\n${fail}\n${raise}\n`);
  expect(rulesRed(dir)).toEqual(["standard"]);
  edit(dir, HANDLER, (text) => text.replace("{ code }", "{ code, retryAfterMs: 1000 }"));
  expect(rulesRed(dir)).toEqual([]);
});

test("standard: a copy of shared code changed by hand is red", () => {
  const dir = fixture();
  mkdirSync(join(dir, "kit"), { recursive: true });
  writeFileSync(join(dir, "kit/poll.ts"), "export const a = 1;\n");
  const copy = join(dir, dirname(HANDLER), "poll.ts");
  writeFileSync(copy, "export const a = 1;\n");
  expect(rulesRed(dir)).toEqual([]);
  writeFileSync(copy, "export const a = 2;\n");
  expect(rulesRed(dir)).toEqual(["standard"]);
});

test("standard: a timeout told as its number, 23", () => {
  const dir = fixture();
  edit(dir, HANDLER, (text) => `${text}\nexport const why = (e: any) => e?.code ?? e?.name;\n`);
  expect(rulesRed(dir)).toEqual(["standard"]);
  edit(dir, HANDLER, (text) => text.replace("=> e?.code", '=> e?.name === "TimeoutError" ? "timeout" : e?.code'));
  expect(rulesRed(dir)).toEqual([]);
});

test.each([
  ["a Telegram bot token", `const t = "${"1234567890"}:${"A".repeat(35)}";`],
  ["an AWS access key", `const k = "AKIA${"Q".repeat(16)}";`],
  ["a long literal for a secret name", `const apiKey = "${"xy".repeat(12)}";`],
])("secret: %s in a handler is red", (_, line) => {
  const dir = fixture();
  edit(dir, HANDLER, (text) => `${text}\n${line}\n`);
  expect(rulesRed(dir)).toEqual(["secret"]);
});

test("secret: a key made of one character is a test's, not a secret", () => {
  const dir = fixture();
  edit(dir, HANDLER, (text) => `${text}\nconst secret = "${"0".repeat(64)}";\n`);
  expect(rulesRed(dir)).toEqual([]);
});

test.each([
  ["a node importing another connector", HANDLER, 'import "../../../../../slack/nodes/v1/slack/post/post";'],
  ["a node importing kit/ (it is ejected alone)", HANDLER, 'import "../../../../../../../kit/fake-http";'],
  ["a test importing another connector", `${ECHO}/tests/say.test.ts`, 'import "../../slack/fake/server";'],
  ["another connector's package", `${ECHO}/fake/server.ts`, 'import "@blok-catalog/slack";'],
  ["a package not in package.json", HANDLER, 'import "node-telegram-api";'],
])("imports: %s is red", (_, file, line) => {
  const dir = fixture();
  edit(dir, file, (text) => `${line}\n${text}`);
  expect(rulesRed(dir)).toEqual(["imports"]);
});

test("imports: the word from in a string is not an import", () => {
  const dir = fixture();
  edit(dir, HANDLER, (text) => `${text}\nconst fields = ["from", "to"];\nconst named = { "x-from": "a", "x-to": "b" };\n`);
  expect(rulesRed(dir)).toEqual([]);
});

describe("recipe", () => {
  const RECIPE = `${PING}/recipe.json`;
  test.each([
    ["a name that is not its folder", (d: string) => editJson(d, RECIPE, (m) => (m.name = "pong"))],
    ["a connector the catalog does not have", (d: string) => editJson(d, RECIPE, (m) => (m.connectors = ["nope"]))],
    ["a block that is not an official @blok block", (d: string) => editJson(d, RECIPE, (m) => (m.blocks = ["@blok/nope"]))],
    ["no title", (d: string) => editJson(d, RECIPE, (m) => delete m.title)],
    ["a title too long for a card", (d: string) => editJson(d, RECIPE, (m) => (m.title = "A title that says far more than a card holds"))],
    ["a title in no language", (d: string) => editJson(d, RECIPE, (m) => (m.titles = { portuguese: "Pingar" }))],
    ["node code in the recipe", (d: string) => writeFileSync(join(d, PING, "handler.ts"), "export default 1;\n")],
    ["a workflow $schema at the wrong depth", (d: string) => editJson(d, `${PING}/workflows/v1/ping/ping.json`, (w) => (w.$schema = "../../.blok/project-workflow.schema.json"))],
    ["no README", (d: string) => rmSync(join(d, PING, "README.md"))],
  ])("%s is red", (_, change) => {
    const dir = fixture();
    change(dir);
    reindex(dir);
    expect(rulesRed(dir)).toEqual(["recipe"]);
  });
});

// A single node, as `blokctl node publish` writes it.
const SHOUT = "nodes/util/shout";
const SHOUT_NODE = `${SHOUT}/nodes/v1/util/shout`;
const SHOUT_FILES: Record<string, unknown> = {
  "node.json": {
    id: "util/shout@1", name: "util/shout", version: "1.0.0", description: "Answers the text in capitals.",
    keywords: ["shout"], effects: [], errors: [], connections: {}, dependencies: {},
    files: ["shout.contract.json", "shout.test.json", "shout.ts"],
  },
  "README.md": "# util/shout@1\n",
  "CHANGELOG.md": "# Changelog\n\n## 1.0.0\n",
  "nodes/v1/util/shout/shout.contract.json": {
    id: "util/shout@1", description: "Answers the text in capitals.",
    input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    output: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
    errors: [], effects: [],
  },
  "nodes/v1/util/shout/shout.ts": "export default async function execute(input: { text: string }) {\n  return { text: input.text.toUpperCase() };\n}\n",
  "nodes/v1/util/shout/shout.test.json": { node: "util/shout@1", cases: [{ name: "caps", input: { text: "hi" }, expect: { output: { text: "HI" } } }] },
};
const withShout = () => {
  const dir = fixture();
  for (const [file, content] of Object.entries(SHOUT_FILES)) {
    const path = join(dir, SHOUT, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  }
  reindex(dir);
  return dir;
};

describe("node", () => {
  test("a published node breaks no rule", () => expect(checkCatalog(withShout())).toEqual([]));
  test.each([
    ["no test cases next to it", (d: string) => rmSync(join(d, SHOUT_NODE, "shout.test.json")), ["node"]],
    ["no CHANGELOG", (d: string) => rmSync(join(d, SHOUT, "CHANGELOG.md")), ["node"]],
    ["an open output", (d: string) => editJson(d, `${SHOUT_NODE}/shout.contract.json`, (c) => delete c.output.additionalProperties), ["node"]],
    ["a version outside its major", (d: string) => editJson(d, `${SHOUT}/node.json`, (m) => (m.version = "2.0.0")), ["node"]],
    ["an import from outside its folder", (d: string) => edit(d, `${SHOUT_NODE}/shout.ts`, (t) => `import "../../../../../../../kit/fake-http";\n${t}`), ["imports"]],
    ["a package node.json does not name", (d: string) => edit(d, `${SHOUT_NODE}/shout.ts`, (t) => `import "left-pad";\n${t}`), ["imports"]],
    ["process.env", (d: string) => edit(d, `${SHOUT_NODE}/shout.ts`, (t) => `${t}\nconst k = process.env.KEY;\n`), ["env"]],
  ])("%s is red", (_, change, red) => {
    const dir = withShout();
    change(dir);
    reindex(dir);
    expect(rulesRed(dir)).toEqual(red);
  });
  test("index: NODES.md edited by hand is red", () => {
    const dir = withShout();
    edit(dir, "NODES.md", (t) => `${t}\nmore\n`);
    expect(rulesRed(dir)).toEqual(["index"]);
  });
});

test("index: a connector changed without bun run index is red", () => {
  const dir = fixture();
  editJson(dir, `${ECHO}/connector.json`, (m) => (m.description = "Something else."));
  expect(rulesRed(dir)).toEqual(["index"]);
});

test.each([
  ["nodes that are not its contracts", (dir: string) => editJson(dir, `${ECHO}/connector.json`, (m) => (m.nodes = ["echo/other@1"]))],
  ["no fake", (dir: string) => rmSync(join(dir, ECHO, "fake"), { recursive: true })],
  ["no tests", (dir: string) => rmSync(join(dir, ECHO, "tests"), { recursive: true })],
  ["dependencies unlike package.json", (dir: string) => editJson(dir, `${ECHO}/package.json`, (p) => (p.dependencies = { zod: "4.0.0" }))],
])("manifest: %s is red", (_, change) => {
  const dir = fixture();
  change(dir);
  expect(rulesRed(dir)).toEqual(["manifest"]);
});

test("adding a whole connector folder and a recipe folder to the live catalog changes no other file", () => {
  const dir = tempDir();
  cpSync(ROOT, dir, { recursive: true, filter: (src) => !/[/\\](node_modules|\.git)([/\\]|$)/.test(src.slice(ROOT.length)) });
  symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
  // A connector with packages keeps its own node_modules: link those too, or its tests cannot load.
  for (const own of new Bun.Glob("connectors/*/*/node_modules").scanSync({ cwd: ROOT, onlyFiles: false }))
    symlinkSync(join(ROOT, own), join(dir, own));
  const snapshot = () =>
    Object.fromEntries(
      [...new Bun.Glob("**/*").scanSync({ cwd: dir, dot: true })]
        .filter((f) => !f.startsWith("node_modules"))
        .map((f) => [f, Bun.hash(readFileSync(join(dir, f))).toString()]),
    );
  const before = snapshot();

  addEcho(dir);
  reindex(dir); // the generator, as the author runs it: bun run index

  const after = snapshot();
  const ours = (f: string) => f.startsWith(`${ECHO}/`) || f.startsWith(`${PING}/`);
  const changed = Object.keys(after).filter((f) => after[f] !== before[f] && !ours(f));
  expect(changed.sort()).toEqual(["NODES.md", "index.json"]); // generated, never hand-edited
  expect(Object.keys(before).filter((f) => !(f in after))).toEqual([]);
  expect(checkCatalog(dir).filter((p) => p.at.startsWith(ECHO) || p.at.startsWith(PING))).toEqual([]);
  const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
  expect(index.connectors.map((c: any) => c.path)).toContain(ECHO);
  expect(index.recipes.map((r: any) => r.path)).toContain(PING);

  // And the gate's other checks see it with no config edited: tsc takes it in, bun test finds its test.
  const tsc = Bun.spawnSync([join(dir, "node_modules/.bin/tsc"), "--noEmit", "--listFilesOnly", "-p", dir]);
  expect(tsc.stdout.toString()).toContain(join(dir, HANDLER));
  const tests = Bun.spawnSync(["bun", "test", "connectors", "-t", "echo says it"], { cwd: dir });
  expect(tests.exitCode).toBe(0); // bun test fails when no test matches the name
  expect(tests.stderr.toString()).toContain(" 1 pass");
}, 30_000);
