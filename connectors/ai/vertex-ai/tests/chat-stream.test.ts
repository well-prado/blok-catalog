// vertex-ai/generate@1 when a caller listens (ctx.write): the text goes out in pieces, and the output is the one of a plain call.
import { afterAll } from "bun:test";
import { chatStreamTests } from "../../../../kit/chat-stream-tests";
import { gemini } from "../../../../kit/fake-chat-stream";
import { startFake } from "../fake/server";
import contract from "../nodes/v1/vertex-ai/generate/generate.contract.json";
import execute from "../nodes/v1/vertex-ai/generate/generate";

const fake = startFake();
afterAll(() => fake.stop());

chatStreamTests({
  protocol: gemini,
  execute,
  contract,
  fake,
  connections: (url) => ({ vertex: { accessToken: "fake-vertex-ai-accesstoken", project: "fake-vertex-ai-project", location: "us-central1", apiBase: url } }),
  secret: "fake-vertex-ai-accesstoken",
  input: (text, over = {}) => ({ model: "gemini-3-flash", messages: [{ role: "user", content: text }], ...over }),
  plain: (content) => ({ candidates: [{ content: { role: "model", parts: [{ text: content }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 3 } }),
  path: "/v1/projects/fake-vertex-ai-project/locations/us-central1/publishers/google/models/gemini-3-flash:streamGenerateContent",
});
