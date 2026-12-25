// gemini/generate@1 when a caller listens (ctx.write): the text goes out in pieces, and the output is the one of a plain call.
import { afterAll } from "bun:test";
import { chatStreamTests } from "../../../../kit/chat-stream-tests";
import { gemini } from "../../../../kit/fake-chat-stream";
import { startFakeGemini, FAKE_KEY } from "../fake/server";
import contract from "../nodes/v1/gemini/generate/generate.contract.json";
import execute from "../nodes/v1/gemini/generate/generate";

const fake = startFakeGemini();
afterAll(() => fake.stop());

chatStreamTests({
  protocol: gemini,
  execute,
  contract,
  fake,
  connections: (url) => ({ gemini: { apiKey: FAKE_KEY, apiBase: `${url}/v1beta` } }),
  secret: FAKE_KEY,
  input: (text, over = {}) => ({ model: "m1", messages: [{ role: "user", content: text }], ...over }),
  over: { "a reply cut by maxTokens": { maxTokens: 2 } },
  plain: (content) => ({ candidates: [{ content: { role: "model", parts: [{ text: content }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 3 } }),
  path: "/v1beta/models/m1:streamGenerateContent",
});
