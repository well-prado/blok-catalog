// The recipe ejected into a real app with the openai connector, run under blokctl dev --workers against its fake. With
// tools, the fake calls the first one (save_note) each time the person speaks, and echoes a tool's answer. What the
// block itself promises (a crash, a person asked, a budget) is tested in BLOK.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const CHAT = "/v1/chat/completions";
const calls = (...names: string[]) => ({
  choices: [{ index: 0, message: { role: "assistant", content: null, tool_calls: names.map((name, k) => ({ id: `c_${k}`, type: "function", function: { name, arguments: "{}" } })) }, finish_reason: "tool_calls" }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
});

describe.skipIf(!hasBlokctl)("ai-agent", () => {
  const openai = startFakeOpenAI();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("ai-agent", {
      connections: { openai: { provider: "openai", fields: { apiKey: FAKE_KEY, apiBase: `${openai.url}/v1` } } },
      env: { BLOK_PUBLIC_AGENT_MODEL: "fake-model" },
      workers: true,
    });
  }, 120_000);
  afterAll(() => {
    app?.stop();
    openai.stop();
  });
  beforeEach(() => openai.reset());

  const call = async (method: string, path: string, user: string | null, body?: unknown) => {
    const headers: Record<string, string> = { "content-type": "application/json", ...(user ? { authorization: `Bearer dev:${user}` } : {}) };
    const res = await fetch(`${app.url}${path}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  };
  const say = (id: string, user: string | null, text: string) => call("POST", `/agent/conversations/${id}/messages`, user, { text });
  const read = (id: string, user: string, after?: number) => call("GET", `/agents/conversations/${id}${after === undefined ? "" : `?after=${after}`}`, user);
  const done = (id: string, user: string, ms = 20_000) =>
    eventually(async () => {
      const { body } = await read(id, user);
      return body.status === "idle" && body;
    }, ms);
  const sent = () => openai.requestsTo(CHAT, "POST").map((r: any) => r.body);

  test("the agent uses a tool for the person who asked, answers, and remembers", async () => {
    expect((await say("a1", "ana", "Remember the milk")).status).toBe(202);
    const talk = await done("a1", "ana");
    expect(talk).toMatchObject({ outcome: "answered" });
    expect(talk.messages.map((m: any) => [m.role, m.text])).toEqual([["user", "Remember the milk"], ["assistant", 'echo: {"saved":1}']]);
    const [asked, answered] = sent();
    expect(asked).toMatchObject({ model: "fake-model", messages: [{ role: "system" }, { role: "user", content: "Remember the milk" }] });
    expect(asked.messages[0].content).toContain("You are the assistant of this product");
    // The model sees what to fill in, and never whose notes they are.
    expect(asked.tools.map((t: any) => [t.function.name, Object.keys(t.function.parameters.properties)])).toEqual([["agent_save_note", ["text"]], ["agent_list_notes", []]]);
    expect(answered.messages.at(-1)).toMatchObject({ role: "tool", content: '{"saved":1}' });

    // The next thing said goes with all that came before, and the notes are ana's only.
    openai.reset();
    openai.script({ path: CHAT, body: calls("agent_list_notes") });
    await say("a1", "ana", "What did I note?");
    await eventually(() => sent().length === 2);
    const again = await done("a1", "ana");
    expect(sent()[0].messages).toHaveLength(6);
    expect(again.messages).toHaveLength(4);
    expect(again.messages.at(-1).text).toContain('"body":"text"');
    expect((await read("a1", "ana", talk.messages.at(-1).seq)).body.messages).toHaveLength(2);

    openai.script({ path: CHAT, body: calls("agent_list_notes") });
    await say("b1", "bia", "What did I note?");
    expect((await done("b1", "bia")).messages.at(-1).text).toBe('echo: {"notes":[]}');
  }, 60_000);

  test("one at a time, and only its owner's: 409, 404; without signing in, 401", async () => {
    openai.script({ path: CHAT, status: 429, headers: { "retry-after": "2" }, body: { error: { message: "slow down", type: "requests" } } });
    expect((await say("busy", "ana", "one")).status).toBe(202);
    expect((await say("busy", "ana", "two")).status).toBe(409);
    await done("busy", "ana", 40_000);
    expect((await say("busy", "eve", "mine now")).status).toBe(404);
    expect((await read("busy", "eve")).status).toBe(404);
    expect((await say("busy", null, "x")).status).toBe(401);
  }, 60_000);

  test("a refusal for good is shown, and the person may write again", async () => {
    openai.script({ path: CHAT, status: 401, body: { error: { message: "bad key" } } });
    await say("fail", "ana", "hello");
    expect(await done("fail", "ana")).toMatchObject({ outcome: "failed" });
    await say("fail", "ana", "again");
    await eventually(async () => (await read("fail", "ana")).body.outcome === "answered");
  }, 40_000);

  test("a model that never stops calling tools is stopped at 8 turns, and the conversation still works after", async () => {
    openai.script({ path: CHAT, body: calls("agent_list_notes"), times: 8 });
    await say("loop", "ana", "go");
    expect(await done("loop", "ana", 40_000)).toMatchObject({ outcome: "too_many_turns" });
    expect(sent()).toHaveLength(8);
    await say("loop", "ana", "stop that");
    await eventually(async () => (await read("loop", "ana")).body.outcome === "answered");
  }, 60_000);
});
