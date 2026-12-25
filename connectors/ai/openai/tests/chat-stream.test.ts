// openai/chat@1 when a caller listens (ctx.write): the text goes out in pieces, and the output is the one of a plain call.
import { afterAll } from "bun:test";
import { chatStreamTests } from "../../../../kit/chat-stream-tests";
import { completions } from "../../../../kit/fake-chat-stream";
import { startFakeOpenAI, FAKE_KEY } from "../fake/server";
import contract from "../nodes/v1/openai/chat/chat.contract.json";
import execute from "../nodes/v1/openai/chat/chat";

const fake = startFakeOpenAI();
afterAll(() => fake.stop());

chatStreamTests({
  protocol: completions,
  execute,
  contract,
  fake,
  connections: (url) => ({ openai: { apiKey: FAKE_KEY, apiBase: `${url}/v1` } }),
  secret: FAKE_KEY,
  input: (text, over = {}) => ({ model: "m1", messages: [{ role: "user", content: text }], ...over }),
  over: { "a reply cut by maxTokens": { maxTokens: 2 } },
  plain: (content) => ({ model: "m1", choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 3 } }),
  path: "/v1/chat/completions",
});
