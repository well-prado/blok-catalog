// The recipe beside ai-agent in a real app, whose agent takes the tools of the fake MCP server.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE_TOKEN, startFakeMcp } from "../../../connectors/ai/mcp/fake/server";
import { FAKE_KEY, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const CHAT = "/v1/chat/completions";

describe.skipIf(!hasBlokctl)("mcp-tools", () => {
  const openai = startFakeOpenAI();
  const mcp = startFakeMcp();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("mcp-tools", {
      also: [["recipe", "ai-agent"]],
      connections: {
        openai: { provider: "openai", fields: { apiKey: FAKE_KEY, apiBase: `${openai.url}/v1` } },
        mcp: { provider: "mcp", fields: { url: `${mcp.url}/mcp`, token: FAKE_TOKEN } },
      },
      env: { BLOK_PUBLIC_AGENT_MODEL: "fake-model" },
      workers: true,
      edit(dir) {
        const file = join(dir, "workflows/v1/agent/answer/answer.json");
        const answer = JSON.parse(readFileSync(file, "utf8"));
        answer.steps.at(-1).inputs.tools = [{ from: "workflows/mcp-tools/list@1", call: "workflows/mcp-tools/call@1", only: ["echo", "fail"] }];
        writeFileSync(file, JSON.stringify(answer));
      },
    });
  }, 120_000);
  afterAll(() => {
    app?.stop();
    openai.stop();
    mcp.stop();
  });
  beforeEach(() => openai.reset());

  const auth = { authorization: "Bearer dev:ana", "content-type": "application/json" };
  const say = async (id: string) => {
    await fetch(`${app.url}/agent/conversations/${id}/messages`, { method: "POST", headers: auth, body: JSON.stringify({ text: "go" }) });
    return eventually(async () => {
      const talk: any = await (await fetch(`${app.url}/agents/conversations/${id}`, { headers: auth })).json();
      return talk.status === "idle" && talk;
    }, 20_000);
  };
  const sent = () => openai.requestsTo(CHAT, "POST").map((r: any) => r.body);

  test("the agent sees only the server's tools that were named, and uses one", async () => {
    const talk = await say("c1");
    expect(sent()[0].tools.map((t: any) => [t.function.name, t.function.description])).toEqual([["echo", "Echoes the text"], ["fail", "Always fails"]]);
    expect(sent()[1].messages.at(-1)).toMatchObject({ role: "tool" });
    expect(JSON.parse(sent()[1].messages.at(-1).content)).toEqual({ status: "called", text: "text" });
    expect(talk.outcome).toBe("answered");
  }, 40_000);

  test("a tool that fails tells the model why, and the agent goes on", async () => {
    openai.script({
      path: CHAT,
      body: {
        choices: [{ index: 0, message: { role: "assistant", content: null, tool_calls: [{ id: "c_1", type: "function", function: { name: "fail", arguments: "{}" } }] }, finish_reason: "tool_calls" }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      },
    });
    expect((await say("c2")).outcome).toBe("answered");
    expect(sent()[1].messages.at(-1).content).toContain("boom: the tool failed");
  }, 40_000);
});
