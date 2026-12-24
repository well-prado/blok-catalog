// The recipe ejected into a real app with the openai connector, run under blokctl dev --workers against its fake. With
// tools, the fake calls the first one (save_note) each time the person speaks, and echoes a tool's answer.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const CHAT = "/v1/chat/completions";
const reply = (message: Record<string, unknown>, finish_reason = "stop") => ({
  choices: [{ index: 0, message: { role: "assistant", content: null, ...message }, finish_reason }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
});
const calls = (...names: string[]) =>
  reply({ tool_calls: names.map((name, k) => ({ id: `c_${k}`, type: "function", function: { name, arguments: "{}" } })) }, "tool_calls");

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
    const res = await fetch(`${app.url}/agent/conversations/${path}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const say = (id: string, user: string | null, text: string) => call("POST", `${id}/messages`, user, { text });
  const done = (id: string, user: string, ms = 20_000) =>
    eventually(async () => {
      const { body } = await call("GET", id, user);
      return body.status !== "thinking" && body;
    }, ms);
  const sent = () => openai.requestsTo(CHAT, "POST").map((r: any) => r.body);

  test("the agent uses a tool for the person who asked, answers, and remembers", async () => {
    const first = await say("a1", "ana", "Remember the milk");
    expect(first).toMatchObject({ status: 202, body: { conversation: "a1", status: "thinking" } });
    const talk = await done("a1", "ana");
    expect(talk).toMatchObject({ status: "idle", error: "" });
    expect(talk.messages.map((m: any) => [m.role, m.text])).toEqual([["user", "Remember the milk"], ["assistant", 'echo: {"saved":1}']]);
    const [asked, answered] = sent();
    expect(asked).toMatchObject({ model: "fake-model", messages: [{ role: "system" }, { role: "user", content: "Remember the milk" }] });
    expect(asked.messages[0].content).toContain("You are the assistant of this product");
    expect(asked.tools.map((t: any) => t.function.name)).toEqual(["save_note", "list_notes"]);
    expect(answered.messages.slice(2)).toMatchObject([{ role: "assistant", tool_calls: [{ function: { name: "save_note" } }] }, { role: "tool", content: '{"saved":1}' }]);

    // The next thing said goes with all that came before, and the notes are ana's only.
    openai.reset();
    openai.script({ path: CHAT, body: calls("list_notes") });
    await say("a1", "ana", "What did I note?");
    const again = await done("a1", "ana");
    expect(sent()[0].messages).toHaveLength(6);
    expect(again.messages.at(-1).text).toContain('"body":"text"');
    expect(again.messages).toHaveLength(4);
    expect((await call("GET", `a1?after=${talk.messages.at(-1).seq}`, "ana")).body.messages).toHaveLength(2);

    openai.script({ path: CHAT, body: calls("list_notes") });
    await say("b1", "bia", "What did I note?");
    expect((await done("b1", "bia")).messages.at(-1).text).toBe('echo: {"notes":[]}');
  }, 60_000);

  test("several calls at once, and a tool that does not exist: each call gets its answer", async () => {
    openai.script({ path: CHAT, body: calls("list_notes", "fly_to_mars", "save_note") });
    await say("many", "carl", "Do it all");
    expect((await done("many", "carl")).status).toBe("idle");
    const answers = sent()[1].messages.filter((m: any) => m.role === "tool");
    expect(Object.fromEntries(answers.map((m: any) => [m.tool_call_id, m.content]))).toEqual({
      c_0: '{"notes":[]}', c_1: "Error: There is no tool with this name.", c_2: '{"saved":0}',
    });
  }, 40_000);

  test("one at a time, and only its owner's: 409, 404; without signing in, 401", async () => {
    openai.script({ path: CHAT, status: 429, headers: { "retry-after": "2" }, body: { error: { message: "slow down", type: "requests" } } });
    expect((await say("busy", "ana", "one")).status).toBe(202);
    expect((await say("busy", "ana", "two")).status).toBe(409);
    expect((await done("busy", "ana")).status).toBe("idle");
    expect((await say("busy", "eve", "mine now")).status).toBe(409);
    expect((await call("GET", "busy", "eve")).status).toBe(404);
    expect((await say("busy", null, "x")).status).toBe(401);
  }, 40_000);

  test("while OpenAI says there are too many calls, the turn waits and goes on", async () => {
    openai.script({ path: CHAT, status: 429, headers: { "retry-after": "1" }, body: { error: { message: "slow down", type: "requests" } }, times: 2 });
    await say("wait", "ana", "hello");
    expect((await done("wait", "ana", 40_000)).status).toBe("idle");
  }, 60_000);

  test("a refusal for good is shown, and the person may write again", async () => {
    openai.script({ path: CHAT, status: 401, body: { error: { message: "bad key" } } });
    await say("fail", "ana", "hello");
    expect(await done("fail", "ana")).toMatchObject({ status: "failed", error: "unauthorized" });
    await say("fail", "ana", "again");
    expect(await done("fail", "ana")).toMatchObject({ status: "idle", error: "" });
  }, 40_000);

  test("a model that never stops calling tools is stopped at 8 turns, and the conversation still works after", async () => {
    openai.script({ path: CHAT, body: calls("list_notes"), times: 8 });
    await say("loop", "ana", "go");
    expect(await done("loop", "ana")).toMatchObject({ status: "failed", error: "too_many_turns" });
    expect(sent()).toHaveLength(8);
    await say("loop", "ana", "stop that");
    expect((await done("loop", "ana")).status).toBe("idle");
  }, 60_000);
});
