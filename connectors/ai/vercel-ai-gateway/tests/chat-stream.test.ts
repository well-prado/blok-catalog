// vercel-ai-gateway/chat@1 when a caller listens (ctx.write): the text goes out in pieces, and the output is the one of a plain call.
import { afterAll } from "bun:test";
import { chatStreamTests } from "../../../../kit/chat-stream-tests";
import { completions } from "../../../../kit/fake-chat-stream";
import { startFake } from "../fake/server";
import contract from "../nodes/v1/vercel-ai-gateway/chat/chat.contract.json";
import execute from "../nodes/v1/vercel-ai-gateway/chat/chat";

const fake = startFake();
afterAll(() => fake.stop());

chatStreamTests({
  protocol: completions,
  execute,
  contract,
  fake,
  connections: (url) => ({ "vercel-ai-gateway": { apiKey: "fake-vercel-ai-gateway-apikey", apiBase: url } }),
  secret: "fake-vercel-ai-gateway-apikey",
  input: (text, over = {}) => ({ model: "m1", messages: [{ role: "user", content: text }], ...over }),
  plain: (content) => ({ model: "m1", choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 3 } }),
  path: "/chat/completions",
});
