// ollama/chat@1 when a caller listens (ctx.write): the text goes out in pieces, and the output is the one of a plain call.
import { afterAll } from "bun:test";
import { chatStreamTests } from "../../../../kit/chat-stream-tests";
import { ollama } from "../../../../kit/fake-chat-stream";
import { startFake } from "../fake/server";
import contract from "../nodes/v1/ollama/chat/chat.contract.json";
import execute from "../nodes/v1/ollama/chat/chat";

const fake = startFake();
afterAll(() => fake.stop());

chatStreamTests({
  protocol: ollama,
  execute,
  contract,
  fake,
  connections: (url) => ({ ollama: { apiBase: url, apiKey: "fake-ollama-apikey" } }),
  secret: "fake-ollama-apikey",
  input: (text, over = {}) => ({ model: "m1", messages: [{ role: "user", content: text }], ...over }),
  plain: (content) => ({ model: "m1", message: { role: "assistant", content }, done: true, done_reason: "stop", prompt_eval_count: 1, eval_count: 3 }),
  path: "/api/chat",
});
