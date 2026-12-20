// anthropic/count-tokens@1 against the fake Messages API (fake/server-v2.ts).
import { afterAll, beforeEach, expect, test } from "bun:test";
import { API_VERSION, FAKE_KEY, startFakeAnthropicV2 } from "../fake/server-v2";
import contract from "../nodes/v1/anthropic/count-tokens/count-tokens.contract.json";
import execute from "../nodes/v1/anthropic/count-tokens/count-tokens";

const fake = startFakeAnthropicV2();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = (over: Record<string, unknown> = {}) => ({ connections: { anthropic: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } } });

test("counts the request's tokens with the same conversion message@2 uses", async () => {
  const out = await execute(
    {
      model: "claude-opus-5-5",
      system: "be brief",
      messages: [
        { role: "user", content: "hello there" },
        { role: "assistant", content: "", toolCalls: [{ id: "t1", name: "f", input: {} }] },
        { role: "tool", toolCallId: "t1", content: "done" },
      ],
      tools: [{ name: "f", inputSchema: { type: "object" } }],
    } as any,
    ctx(),
  );
  expect(out.inputTokens).toBeGreaterThan(0);
  expect(Object.keys(out)).toEqual(contract.output.required);
  const req = fake.requests[0]!;
  expect(req.path).toBe("/v1/messages/count_tokens");
  expect(req.headers.get("anthropic-version")).toBe(API_VERSION);
  expect(req.body.messages[2]).toEqual({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "done" }] });
  expect(req.body.tools).toEqual([{ name: "f", input_schema: { type: "object" } }]);
  expect(req.body.max_tokens).toBeUndefined();
});

test("an unknown model: not_found; a wrong key: unauthorized; 429: rate_limited", async () => {
  const run = (input: any, c = ctx()) => execute(input, c).catch((e: any) => e.code);
  const msgs = [{ role: "user", content: "x" }];
  expect(await run({ model: "no-such-model", messages: msgs })).toBe("not_found");
  expect(await run({ model: "m", messages: msgs }, ctx({ apiKey: "nope" }))).toBe("unauthorized");
  expect(await run({ model: "fake-busy", messages: msgs })).toBe("rate_limited");
  expect(await run({ model: "m", messages: [{ role: "assistant", content: "x" }] })).toBe("invalid_input");
});

test("nothing listening: upstream_unavailable", async () => {
  const e: any = await execute({ model: "m", messages: [{ role: "user", content: "x" }] } as any, ctx({ apiBase: "http://127.0.0.1:9" })).catch((e) => e);
  expect(e.code).toBe("upstream_unavailable");
});
