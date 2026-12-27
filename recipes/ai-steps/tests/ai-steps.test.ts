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

  // Not spawnSync: the fake answers from this process.
  const evaluate = async (workflow: string) => {
    const run = Bun.spawn([Bun.env.BLOKCTL ?? "blokctl", "eval", workflow, "--yes", "--json", "--no-save"], {
      cwd: app.dir, env: { ...Bun.env, BLOK_PUBLIC_AI_MODEL: "fake-model" }, stdout: "pipe", stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
    if (code !== 0) throw new Error(`${out}${err}`);
    return JSON.parse(out).round.cases as { name: string; output: any; scores: Record<string, number>; why?: Record<string, string> }[];
  };

  test("blokctl eval scores the example cases of classify", async () => {
    const cases = await evaluate("ai/classify");
    // The fake always answers the first label, billing: right for the two cases about money.
    expect(cases.map((c) => c.scores.label)).toEqual([1, 1, 0, 0, 0, 0]);
  }, 30_000);

  test("the judge gets what was asked and answered as data, and says why", async () => {
    openai.script({ path: CHAT, body: { choices: [{ message: { role: "assistant", content: "A lamp is late." }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } } });
    const cases = await evaluate("ai/summarize");
    expect(cases).toHaveLength(3);
    for (const c of cases) expect(c).toMatchObject({ scores: { faithful: 0 }, why: { faithful: "text" } });
    const judged = openai.requestsTo(CHAT, "POST").map((r: any) => r.body).filter((b: any) => b.response_format);
    expect(judged).toHaveLength(3);
    for (const { messages, response_format } of judged) {
      expect(messages[0].content).toContain("0: something is invented");
      const said = JSON.parse(messages[1].content);
      expect(Object.keys(said).sort()).toEqual(["answered", "asked", "expected"]);
      expect(said.asked.words).toBe(20);
      expect(response_format.json_schema.schema.properties.score.enum).toEqual([0, 0.25, 0.5, 0.75, 1]);
    }
    expect(judged.some((b: any) => b.messages[1].content.includes("A lamp is late."))).toBe(true);
  }, 30_000);
});
