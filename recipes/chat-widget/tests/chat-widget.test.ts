// The recipe ejected into a real app with the openai connector, run under blokctl dev against its fake: first the routes, as
// the window calls them, then the window itself in a browser, on a page of another site. The browser part needs Playwright
// and its Chromium: installed where bun finds it, or PLAYWRIGHT=<path of its index.js>; without it, it is skipped.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE_KEY, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const NAME = Bun.env.PLAYWRIGHT ?? "playwright";
const chromium: any = await import(NAME).then((m) => m.chromium ?? m.default?.chromium, () => null);
if (!chromium) console.warn("skipped: the chat window's browser tests need playwright");

const COMPLETIONS = "/v1/chat/completions";
const openai = startFakeOpenAI();
let app: RecipeApp;
let site: ReturnType<typeof Bun.serve>; // a site of another address, allowed
let other: ReturnType<typeof Bun.serve>; // one nobody allowed
let html = "";
const page = () => new Response(html, { headers: { "content-type": "text/html" } });
const origin = (s: typeof site) => `http://127.0.0.1:${s.port}`;

beforeAll(async () => {
  if (!hasBlokctl) return;
  site = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: page });
  other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: page });
  app = await ejected();
}, 60_000);
const ejected = (more: (dir: string) => void = () => {}, setup: object = {}) =>
  recipeApp("chat-widget", {
    connections: { openai: { provider: "openai", fields: { apiKey: FAKE_KEY, apiBase: `${openai.url}/v1` } } },
    env: { BLOK_PUBLIC_CHAT_MODEL: "gpt-test" },
    edit(dir) {
      const file = join(dir, "blok.json");
      const blok = JSON.parse(readFileSync(file, "utf8"));
      writeFileSync(file, JSON.stringify({ ...blok, defaults: { ...blok.defaults, cors: [{ prefix: "/chat/", origins: [origin(site)] }] } }));
      more(dir);
    },
    ...setup,
  });
afterAll(() => {
  app?.stop();
  site?.stop(true);
  other?.stop(true);
  openai.stop();
});

const call = (method: string, path: string, token?: string, body?: object, headers: Record<string, string> = {}) =>
  fetch(`${app.url}/chat${path}`, { method, headers: { ...(token && { "x-chat-token": token }), ...(body && { "content-type": "application/json" }), ...headers }, body: body && JSON.stringify(body) });
const start = async () => (await (await call("POST", "/session")).json()) as { visitor: string; token: string };
const say = (token: string, id: string, text: string) => call("POST", "/messages", token, { id, text });
const events = (raw: string) =>
  raw.split("\n\n").filter((e) => /^data:/m.test(e)).map((e) => ({ event: /^event: (.*)$/m.exec(e)?.[1], data: JSON.parse(/^data: (.*)$/m.exec(e)![1]!) }));
const history = async (token: string) => ((await (await call("GET", "/messages", token)).json()) as any).messages.map((m: any) => [m.role, m.text]);
const db = <T>(use: (d: Database) => T): T => {
  const d = new Database(join(app.dir, ".blok/dev.sqlite"));
  try {
    d.run("PRAGMA busy_timeout = 5000"); // the app writes to it too
    return use(d);
  } finally {
    d.close();
  }
};
const forgetLimits = () => db((d) => d.run("DELETE FROM blok_limits"));
const asked = () => openai.requestsTo(COMPLETIONS).length;

describe.skipIf(!hasBlokctl)("the routes", () => {
  test("an answer comes in pieces, is kept, and the next one knows what was said", async () => {
    const { token } = await start();
    const got = events(await (await say(token, "message-1", "is it open on Sunday")).text());
    expect(got[0]!.event).toBe("thinking");
    expect(got.filter((e) => e.event === "delta").length).toBeGreaterThan(2);
    expect(got.at(-1)).toEqual({ event: "done", data: { id: "message-1", text: "echo: is it open on Sunday" } });
    await (await say(token, "message-2", "and Monday")).text();
    const sent = openai.requestsTo(COMPLETIONS).at(-1)!.body.messages;
    expect(sent.map((m: any) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(await history(token)).toEqual([["user", "is it open on Sunday"], ["assistant", "echo: is it open on Sunday"], ["user", "and Monday"], ["assistant", "echo: and Monday"]]);
  });

  test("the same message sent again gets the same answer, and the model is not asked twice", async () => {
    const { token } = await start();
    await (await say(token, "message-1", "hello")).text();
    const before = asked();
    expect(events(await (await say(token, "message-1", "hello")).text())).toEqual([{ event: "done", data: { id: "message-1", text: "echo: hello" } }]);
    expect(asked()).toBe(before);
  });

  test("a model that is down answers an error, keeps the question once, and trying again works", async () => {
    const { token } = await start();
    openai.script({ method: "POST", path: COMPLETIONS, status: 503, times: 1 });
    expect(events(await (await say(token, "message-1", "hello")).text()).at(-1)!.event).toBe("error");
    expect(await history(token)).toEqual([["user", "hello"]]);
    expect(events(await (await say(token, "message-1", "hello")).text()).at(-1)!.data.text).toBe("echo: hello");
    expect(await history(token)).toEqual([["user", "hello"], ["assistant", "echo: hello"]]);
  });

  test("a visitor sees only their own conversation, and a token nobody has sees none", async () => {
    const [ana, bia] = [await start(), await start()];
    await (await say(ana.token, "message-1", "my secret is 4242")).text();
    await (await say(bia.token, "message-1", "what is the secret")).text();
    expect(JSON.stringify(await history(bia.token))).not.toContain("4242");
    expect(JSON.stringify(openai.requestsTo(COMPLETIONS).at(-1)!.body)).not.toContain("4242");
    expect((await call("GET", `/updates/${ana.visitor}`, "made-up")).status).toBe(401);
    expect((await call("GET", "/messages")).status).toBe(400); // no token at all
    for (const token of ["made-up", ana.visitor]) {
      expect((await call("GET", "/messages", token)).status).toBe(401);
      expect((await call("POST", "/messages", token, { id: "message-1", text: "x" })).status).toBe(401);
      expect((await call("DELETE", "/session", token)).status).toBe(401);
    }
    expect(db((d) => JSON.stringify(d.query("SELECT * FROM chat_widget_visitors").all()))).not.toContain(ana.token);
  });

  test("each visitor has a limit, and an address too", async () => {
    forgetLimits();
    const [ana, bia] = [await start(), await start()];
    const codes: number[] = [];
    for (let i = 0; i < 21; i++) {
      const res = await say(ana.token, `message-${i}`, "hi");
      codes.push(res.status);
      await res.text();
    }
    expect(codes).toEqual([...Array(20).fill(200), 429]);
    const sent = openai.requestsTo(COMPLETIONS).at(-1)!.body.messages.map((m: any) => m.role);
    expect([sent.length, sent[1]]).toEqual([20, "user"]); // the prompt and 19: of the last 20, the first was an answer
    expect((await say(bia.token, "message-1", "hi")).status).toBe(200);
    const opened = await Promise.all(Array.from({ length: 20 }, async () => (await call("POST", "/session")).status));
    expect(opened.filter((s) => s === 429)).toHaveLength(2); // two were open already
    forgetLimits();
  }, 30_000);

  test("a body that is not a message is refused before the model", async () => {
    const { token } = await start();
    const before = asked();
    for (const body of [{ id: "message-1", text: "  " }, { id: "x", text: "hi" }, { id: "message-1", text: "x".repeat(4001) }, { id: "message-1" }]) expect((await call("POST", "/messages", token, body)).status).toBe(422);
    expect(asked()).toBe(before);
  });

  test("only the sites named in blok.json may call it from a browser", async () => {
    const allowed = async (from: string) =>
      (await call("OPTIONS", "/messages", undefined, undefined, { origin: from, "access-control-request-method": "POST", "access-control-request-headers": "content-type,x-chat-token" })).headers.get("access-control-allow-origin");
    expect(await allowed(origin(site))).toBe(origin(site));
    expect(await allowed(origin(other))).toBeNull();
  });

  test("starting again deletes everything, and so do 30 days of silence", async () => {
    const [ana, bia] = [await start(), await start()];
    for (const v of [ana, bia]) await (await say(v.token, "message-1", "hello")).text();
    expect((await call("DELETE", "/session", ana.token)).status).toBe(204);
    expect((await call("GET", "/messages", ana.token)).status).toBe(401);
    const left = (id: string) => db((d) => (d.query("SELECT COUNT(*) AS n FROM chat_widget_messages WHERE visitor = ?").get(id) as any).n);
    expect([left(ana.visitor), left(bia.visitor)]).toEqual([0, 2]);
    db((d) => d.run("UPDATE chat_widget_visitors SET seen_at = '2020-01-01T00:00:00Z' WHERE id = ?", [bia.visitor]));
    const cara = await start();
    const run = Bun.spawnSync([Bun.env.BLOKCTL ?? "blokctl", "run", "workflows/chat-widget/purge@1", "--input", "{}", "--db", `sqlite://${join(app.dir, ".blok/dev.sqlite")}`], { cwd: app.dir, stderr: "pipe" });
    expect(run.stderr.toString() + run.exitCode).toEndWith("0");
    expect(left(bia.visitor)).toBe(0);
    expect((await call("GET", "/messages", cara.token)).status).toBe(200);
  }, 20_000);
});

describe.skipIf(!hasBlokctl)("an agent with tools, as the README says", () => {
  test("its two files, written in the app, answer later, in order, with the conversation in mind", async () => {
    const readme = readFileSync(join(import.meta.dir, "../README.md"), "utf8");
    const files = [...readme.matchAll(/```json file=(\S+)\n([\s\S]*?)```/g)];
    expect(files.map((f) => f[1])).toEqual(["answer", "agent"].map((n) => `workflows/v1/chat-widget/${n}/${n}.json`));
    const agent = await ejected((dir) => {
      for (const [, path, text] of files) {
        mkdirSync(join(dir, path!, ".."), { recursive: true });
        writeFileSync(join(dir, path!), text!);
      }
    }, { also: [["recipe", "ai-agent"]], workers: true, env: { BLOK_PUBLIC_CHAT_MODEL: "gpt-test", BLOK_PUBLIC_AGENT_MODEL: "gpt-test" } });
    try {
      const at = async (method: string, path: string, token?: string, body?: object) =>
        fetch(`${agent.url}/chat${path}`, { method, headers: { ...(token && { "x-chat-token": token }), ...(body && { "content-type": "application/json" }) }, body: body && JSON.stringify(body) });
      const { token } = (await (await at("POST", "/session")).json()) as any;
      openai.reset();
      const first = events(await (await at("POST", "/messages", token, { id: "message-1", text: "open on Sunday" })).text());
      expect(first.at(-1)).toEqual({ event: "done", data: { id: "message-1", text: null } });
      await (await at("POST", "/messages", token, { id: "message-1", text: "open on Sunday" })).text(); // the same one again
      await (await at("POST", "/messages", token, { id: "message-2", text: "and Monday" })).text();
      const said = async () => ((await (await at("GET", "/messages", token)).json()) as any).messages.map((m: any) => [m.role, m.text]);
      for (let i = 0; i < 100 && (await said()).length < 4; i++) await Bun.sleep(100);
      expect((await said()).filter((m: any) => m[0] === "assistant")).toEqual([["assistant", "echo: open on Sunday"], ["assistant", "echo: and Monday"]]);
      expect(openai.requestsTo(COMPLETIONS).map((r: any) => r.body.messages.length)).toEqual([2, 4]);
    } finally {
      agent.stop();
    }
  }, 60_000);
});

describe.skipIf(!hasBlokctl || !chromium)("the window, on a page of another site", () => {
  let browser: any;
  beforeAll(async () => void (browser = await chromium.launch()), 30_000);
  afterAll(() => browser?.close());

  const visit = async (data = "", options: object = {}, at = site, from = app, head = "") => {
    html = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width">${head}<style>* { color: red; font-size: 40px }</style><h1>Shop</h1><div id="here" style="height:500px"></div><script src="${from.url}/chat/widget.js" ${data}></script></html>`;
    const tab = await (await browser.newContext(options)).newPage();
    tab.setDefaultTimeout(5000);
    tab.problems = [];
    tab.on("pageerror", (e: Error) => tab.problems.push(e.message));
    await tab.goto(origin(at));
    return tab;
  };
  const texts = (tab: any) => tab.locator(".msg").allInnerTexts();
  const answered = (tab: any, text: string) => tab.locator(".msg.assistant", { hasText: text }).waitFor();

  test("by keyboard alone: open, ask, read the answer, close; and it is all there after a reload", async () => {
    forgetLimits();
    const tab = await visit('data-title="Help" data-color="#0b7a5b"');
    await tab.keyboard.press("Tab");
    await tab.keyboard.press("Enter");
    await tab.getByRole("dialog", { name: "Help" }).waitFor();
    await tab.keyboard.type("is it open?");
    await tab.keyboard.press("Enter");
    await answered(tab, "echo: is it open?");
    expect(await tab.getByRole("log").getAttribute("aria-busy")).toBe("false");
    await tab.keyboard.type("line one");
    await tab.keyboard.press("Shift+Enter");
    await tab.keyboard.type("line two");
    await tab.keyboard.press("Enter");
    await answered(tab, "line two");
    await tab.keyboard.press("Escape");
    expect(await tab.getByRole("dialog").count()).toBe(0);
    expect(await tab.evaluate(() => document.querySelector("body > div:last-of-type")!.shadowRoot!.activeElement!.className)).toBe("launch");
    const said = await tab.locator(".msg").allTextContents();
    await tab.reload();
    await tab.getByRole("button", { name: "Open the chat" }).click();
    await answered(tab, "line two");
    expect(await tab.locator(".msg").allTextContents()).toEqual(said);
    expect(said).toHaveLength(5);
    expect(tab.problems).toEqual([]);
    await tab.context().close();
  }, 30_000);

  test("what comes back is text, never HTML; an address is a link", async () => {
    const tab = await visit('data-target="#here"');
    await tab.getByRole("textbox").fill('<img src=x onerror="window.owned=1"> see https://example.com/a?b=1. javascript:alert(1)');
    await tab.keyboard.press("Enter");
    await answered(tab, "echo:");
    await tab.locator('[role=log][aria-busy="false"]').waitFor();
    expect(await tab.locator(".msg img").count()).toBe(0);
    expect(await tab.evaluate(() => (window as any).owned)).toBeUndefined();
    expect(await tab.locator(".msg.assistant a").evaluateAll((all: HTMLAnchorElement[]) => all.map((a) => a.getAttribute("href")))).toEqual(["https://example.com/a?b=1"]);
    await tab.context().close();
  }, 30_000);

  test("an answer that fails says so and is tried again, also after a reload", async () => {
    const tab = await visit('data-target="#here"');
    openai.script({ method: "POST", path: COMPLETIONS, status: 503, times: 2 });
    await tab.getByRole("textbox").fill("hello");
    await tab.keyboard.press("Enter");
    await tab.getByRole("button", { name: "Try again" }).click();
    await tab.getByText("The answer did not come.").waitFor();
    await tab.reload();
    await tab.getByRole("button", { name: "Try again" }).click();
    await answered(tab, "echo: hello");
    expect(await texts(tab)).toHaveLength(3);
    await tab.context().close();
  }, 30_000);

  test("starting again asks first, then forgets", async () => {
    const tab = await visit('data-target="#here" data-lang="pt"');
    await tab.getByRole("textbox").fill("oi");
    await tab.keyboard.press("Enter");
    await answered(tab, "echo: oi");
    await tab.getByRole("button", { name: "Recomeçar" }).click();
    await tab.getByRole("button", { name: "Manter" }).click();
    expect(await texts(tab)).toHaveLength(3);
    await tab.getByRole("button", { name: "Recomeçar" }).click();
    await tab.getByRole("button", { name: "Apagar" }).click();
    expect(await tab.locator(".msg").count()).toBe(1);
    await tab.reload();
    await tab.getByText("Oi! Como posso ajudar?").waitFor();
    expect(await tab.locator(".msg").count()).toBe(1);
    await tab.context().close();
  }, 30_000);

  test("a site nobody allowed gets no answer", async () => {
    const before = asked();
    const tab = await visit('data-target="#here"', {}, other);
    await tab.getByRole("textbox").fill("hello");
    await tab.keyboard.press("Enter");
    await tab.getByText("The answer did not come.").waitFor();
    expect(asked()).toBe(before);
    await tab.context().close();
  }, 30_000);

  test("on a phone it takes the whole screen, and a strict page's rules do not break it", async () => {
    const strict = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${app.url}; connect-src ${app.url}">`;
    const tab = await visit("", { viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: true }, site, app, strict);
    await tab.getByRole("button", { name: "Open the chat" }).tap();
    expect(await tab.getByRole("dialog").boundingBox()).toEqual({ x: 0, y: 0, width: 375, height: 700 });
    await tab.getByRole("button", { name: "Close the chat" }).tap();
    await tab.getByRole("button", { name: "Open the chat" }).waitFor();
    await tab.context().close();
  }, 30_000);

  test("an answer that comes later, after a person approves it, shows up in the open window", async () => {
    const asks = '{"$schema":"../../../../.blok/project-workflow.schema.json","version":"1.0.0",';
    const slow = await ejected((dir) => {
      const put = (name: string, text: string) => (mkdirSync(join(dir, "workflows/v1/chat-widget", name), { recursive: true }), writeFileSync(join(dir, `workflows/v1/chat-widget/${name}/${name}.json`), text));
      const answer = JSON.parse(readFileSync(join(dir, "workflows/v1/chat-widget/answer/answer.json"), "utf8"));
      put("answer", JSON.stringify({ ...answer, result: { ...answer.result, later: true } }));
      put("approve", `${asks}"name":"chat-widget/approve","description":"A person's screen.","trigger":{"http":{"method":"POST","path":"/approve","errors":{"invalid_input":400}}},
        "steps":[{"name":"waiting","node":"db/query@1","inputs":{"query":"chat-widget/waiting"}},{"name":"told","node":"workflows/chat-widget/tell@1","inputs":{"visitor":"\${waiting.rows.0.visitor}","message":"\${waiting.rows.0.id}","text":"Approved."}}],"result":{"kept":"\${told.kept}"}}`);
      writeFileSync(join(dir, "queries/chat-widget/waiting.sql"), "SELECT visitor, id FROM chat_widget_messages WHERE role = 'user' ORDER BY seq DESC LIMIT 1");
    });
    try {
      const tab = await visit('data-target="#here"', {}, site, slow);
      await tab.getByRole("textbox").fill("refund me");
      await tab.keyboard.press("Enter");
      await tab.getByText("A person is looking at this.").waitFor();
      const from = Date.now();
      expect(await (await fetch(`${slow.url}/approve`, { method: "POST" })).json()).toEqual({ kept: 1 });
      await answered(tab, "Approved.");
      expect(Date.now() - from).toBeLessThan(5000); // told by the channel, not found by the next look
      expect(await tab.getByText("A person is looking at this.").count()).toBe(0);
      expect(await (await fetch(`${slow.url}/approve`, { method: "POST" })).json()).toEqual({ kept: 0 });
      await tab.context().close();
    } finally {
      slow.stop();
    }
  }, 40_000);
});
