// The recipe ejected into a real app with the openai connector, run under blokctl dev against its fake, which answers a
// schema with a value that fits it (the first label, "text", 1, true) and anything else with an echo.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const CHAT = "/v1/chat/completions";

describe.skipIf(!hasBlokctl)("ai-steps", () => {
  const openai = startFakeOpenAI();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("ai-steps", {
      connections: { openai: { provider: "openai", fields: { apiKey: FAKE_KEY, apiBase: `${openai.url}/v1` } } },
      env: { BLOK_PUBLIC_AI_MODEL: "fake-model" },
    });
  }, 120_000);
  afterAll(() => {
    app?.stop();
    openai.stop();
  });
  beforeEach(() => openai.reset());

  const triage = async (message: string, user: string | null = "ana") => {
    const headers: Record<string, string> = { "content-type": "application/json", ...(user ? { authorization: `Bearer dev:${user}` } : {}) };
    const res = await fetch(`${app.url}/ai/triage`, { method: "POST", headers, body: JSON.stringify({ message }) });
    return { status: res.status, body: await res.json() };
  };

  test("the four steps, each with its own schema", async () => {
    const { status, body } = await triage("I was charged twice for A-1234");
    expect(status).toBe(200);
    expect(body).toMatchObject({ team: "billing", why: "text", mood: { sentiment: "positive", score: 1, urgent: true }, summary: "echo: I was charged twice for A-1234" });
    expect(Object.keys(body.order).sort().reverse()).toEqual(["orderNumber", "amountCents"]);
    const sent = openai.requestsTo(CHAT, "POST").map((r: any) => r.body);
    expect(sent).toHaveLength(4);
    for (const body of sent) expect(body.messages.at(-1)).toEqual({ role: "user", content: "I was charged twice for A-1234" });
    const schemas = sent.map((b: any) => b.response_format?.json_schema.schema.properties).filter(Boolean);
    expect(schemas.find((p: any) => p.label).label.enum).toEqual(["billing", "technical", "sales", "other"]);
    expect(sent.find((b: any) => !b.response_format).messages[0].content).toContain("at most 20 words");
  }, 30_000);

  test("a model that declines: no_answer, a 422; without signing in, 401 and nothing asked", async () => {
    openai.script({ path: CHAT, times: 4, body: { choices: [{ message: { role: "assistant", content: null, refusal: "No." }, finish_reason: "stop" }], usage: {} } });
    const { status, body } = await triage("x");
    expect(status).toBe(422);
    expect(JSON.stringify(body)).toContain("no_answer");
    openai.reset();
    expect((await triage("x", null)).status).toBe(401);
    expect(openai.requests).toHaveLength(0);
  }, 30_000);
});
