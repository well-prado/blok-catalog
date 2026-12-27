// The recipe beside approvals-slack in a real app, run under blokctl dev --workers against a fake Slack and the fake OpenAI,
// whose model calls the first tool it is given and echoes the last message. The one tool here asks a person first.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE_KEY, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";
import { startFakeHttp } from "../../../kit/fake-http";

const SECRET = "fake-signing-secret";
const CHAT = "/v1/chat/completions";
const REFUND = {
  $schema: "../../../../.blok/project-workflow.schema.json",
  name: "orders/refund",
  description: "Gives back money of an order.",
  version: "1.0.0",
  input: { type: "object", required: ["order", "person"], additionalProperties: false, properties: { order: { type: "string" }, person: { type: "string" } } },
  steps: [{ name: "done", node: "data/map@1", inputs: { refunded: "${request.body.order}", by: "${request.body.person}" } }],
  result: "${done}",
};

describe.skipIf(!hasBlokctl)("slack-assistant", () => {
  const openai = startFakeOpenAI();
  const slack = startFakeHttp((req) => Response.json({ ok: true, channel: req.body.channel, ts: "1700000000.000900" }));
  let app: RecipeApp;
  let tools: RecipeApp;
  const start = (setup: object = {}) =>
    recipeApp("slack-assistant", {
      connections: {
        slack: { provider: "slack", fields: { botToken: "fake", signingSecret: SECRET, apiBase: slack.url } },
        openai: { provider: "openai", fields: { apiKey: FAKE_KEY, apiBase: `${openai.url}/v1` } },
      },
      env: { BLOK_PUBLIC_ASSISTANT_MODEL: "fake-model", BLOK_PUBLIC_APP_URL: "https://app.example.com" },
      workers: true,
      ...setup,
    });
  beforeAll(async () => {
    [app, tools] = await Promise.all([
      start(),
      start({
        also: [["recipe", "approvals-slack"]],
        edit(dir: string) {
          mkdirSync(join(dir, "workflows/v1/orders/refund"), { recursive: true });
          writeFileSync(join(dir, "workflows/v1/orders/refund/refund.json"), JSON.stringify(REFUND));
          const file = join(dir, "workflows/v1/slack-assistant/answer/answer.json");
          const answer = JSON.parse(readFileSync(file, "utf8"));
          Object.assign(answer.steps.at(-1).inputs, {
            tools: [{ workflow: "workflows/orders/refund@1", with: { person: "${request.body.person}" }, use: "ask" }],
            approval: { approvers: [{ id: "ana", name: "Ana", slack: "UANA" }], expiresIn: "1d" },
          });
          writeFileSync(file, JSON.stringify(answer));
        },
      }),
    ]);
  }, 120_000);
  afterAll(() => {
    app?.stop();
    tools?.stop();
    openai.stop();
    slack.stop();
  });
  beforeEach(() => (openai.reset(), slack.reset()));

  let n = 0;
  const event = (inner: object) => ({ type: "event_callback", team_id: "T1", event_id: `Ev${++n}`, event: { user: "U1", ts: `17000000${10 + n}.000100`, ...inner } });
  const mention = (text: string, more: object = {}) => event({ type: "app_mention", channel: "C1", text, ...more });
  const direct = (text: string, more: object = {}) => event({ type: "message", channel_type: "im", channel: "D1", text, ...more });
  const post = async (body: string, path = "/webhooks/slack", secret = SECRET, to = app) => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}`;
    return fetch(`${to.url}${path}`, { method: "POST", headers: { "content-type": path.includes("approvals") ? "application/x-www-form-urlencoded" : "application/json", "x-slack-signature": signature, "x-slack-request-timestamp": timestamp }, body });
  };
  const tell = async (e: object, to = app) => (await post(JSON.stringify(e), undefined, undefined, to)).status;
  const messages = () => slack.requests.filter((r) => r.path.endsWith("/chat.postMessage")).map((r) => r.body);
  const sent = () => messages().map((m) => [m.channel, m.thread_ts ?? null, m.text]);
  const asked = () => openai.requestsTo(CHAT, "POST").map((r: any) => r.body.messages);

  test("a mention is answered in its thread, which is one conversation for everybody in it; one sent twice is answered once", async () => {
    const first = mention("<@UBOT> where is the wiki?");
    const root = (first.event as any).ts;
    expect(await tell(first)).toBe(200);
    await eventually(() => sent().length === 1);
    expect(await tell(first)).toBe(200);
    await tell(mention("<@UBOT> and the calendar?", { user: "U2", thread_ts: root }));
    await eventually(() => sent().length === 2);
    await tell(mention("<@UBOT> hi"));
    await eventually(() => sent().length === 3);
    expect(sent().slice(0, 2)).toEqual([["C1", root, "echo: <@UBOT> where is the wiki?"], ["C1", root, "echo: <@UBOT> and the calendar?"]]);
    expect(sent()[2]![1]).not.toBe(root);
    expect(asked().map((m) => m.length)).toEqual([2, 4, 2]); // the system's text first
    expect(asked()[0][0].content).toContain("You are the assistant of this team");
  }, 60_000);

  test("a private message is answered without a thread; what the bot itself wrote, an edit and a channel's chatter are left alone", async () => {
    await tell(direct("echo: hello", { bot_id: "B1" }));
    await tell(direct("edited", { subtype: "message_changed" }));
    await tell(event({ type: "message", channel_type: "channel", channel: "C1", text: "lunch?" }));
    await tell(direct("hello"));
    await eventually(() => sent().length === 1);
    await Bun.sleep(500);
    expect(sent()).toEqual([["D1", null, "echo: hello"]]);
  }, 40_000);

  test("Slack's check of the address, and a wrong signature", async () => {
    const check = await post(JSON.stringify({ type: "url_verification", challenge: "abc123" }));
    expect([check.status, await check.json()]).toEqual([200, { challenge: "abc123" }]);
    expect((await post(JSON.stringify(direct("x")), undefined, "wrong")).status).toBe(401);
  }, 20_000);

  test("a tool waits for a person's button, and only then runs and the answer goes out", async () => {
    await tell(direct("refund it"), tools);
    const question: any = await eventually(() => messages().find((m) => m.channel === "UANA"), 20_000);
    await Bun.sleep(300);
    expect(sent().filter(([to]) => to === "D1")).toEqual([]);
    const button = question.blocks[1].elements[0];
    const press = { type: "block_actions", user: { id: "UANA" }, channel: { id: "UANA" }, message: { ts: "1700000000.000900", blocks: question.blocks }, actions: [{ block_id: question.blocks[1].block_id, action_id: button.action_id, value: button.value }] };
    expect((await post(new URLSearchParams({ payload: JSON.stringify(press) }).toString(), "/webhooks/approvals/slack", undefined, tools)).status).toBe(200);
    await eventually(() => sent().some(([to]) => to === "D1"), 20_000);
    expect(sent().find(([to]) => to === "D1")![2]).toBe('echo: {"by":"U1","refunded":"text"}');
  }, 60_000);

  test("when the model refuses, the person is told", async () => {
    openai.script({ path: CHAT, status: 401, body: { error: { message: "bad key" } } });
    await tell(direct("hello", { channel: "D9" }));
    await eventually(() => sent().length === 1, 20_000);
    expect(sent()[0]).toEqual(["D9", null, expect.stringContaining("Sorry, I could not answer")]);
  }, 40_000);
});
