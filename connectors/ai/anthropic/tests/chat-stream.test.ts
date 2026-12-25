// anthropic/message@2 when a caller listens (ctx.write): the text goes out in pieces, and the output is the one of a plain call.
import { afterAll } from "bun:test";
import { chatStreamTests } from "../../../../kit/chat-stream-tests";
import { claude } from "../../../../kit/fake-chat-stream";
import { startFakeAnthropicV2, FAKE_KEY } from "../fake/server-v2";
import contract from "../nodes/v2/anthropic/message/message.contract.json";
import execute from "../nodes/v2/anthropic/message/message";

const fake = startFakeAnthropicV2();
afterAll(() => fake.stop());

chatStreamTests({
  protocol: claude,
  execute,
  contract,
  fake,
  connections: (url) => ({ anthropic: { apiKey: FAKE_KEY, apiBase: url } }),
  secret: FAKE_KEY,
  input: (text, over = {}) => ({ model: "m1", messages: [{ role: "user", content: text }], maxTokens: 100, ...over }),
  over: { "a reply cut by maxTokens": { maxTokens: 2 }, "a refusal": { model: "fake-refuse" } },
  plain: (content) => ({ type: "message", role: "assistant", content: [{ type: "text", text: content }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 3 } }),
  path: "/v1/messages",
});
