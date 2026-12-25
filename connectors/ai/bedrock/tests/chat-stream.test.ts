// bedrock/chat@1 when a caller listens (ctx.write): the text goes out in pieces, and the output is the one of a plain call.
import { afterAll } from "bun:test";
import { chatStreamTests } from "../../../../kit/chat-stream-tests";
import { converse } from "../../../../kit/fake-chat-stream";
import { startFake } from "../fake/server";
import contract from "../nodes/v1/bedrock/chat/chat.contract.json";
import execute from "../nodes/v1/bedrock/chat/chat";

const fake = startFake();
afterAll(() => fake.stop());

chatStreamTests({
  protocol: converse,
  execute,
  contract,
  fake,
  connections: (url) => ({ bedrock: { region: "us-east-1", apiKey: "fake-bedrock-apikey", apiBase: url } }),
  secret: "fake-bedrock-apikey",
  input: (text, over = {}) => ({ model: "us.amazon.nova-lite-v1:0", messages: [{ role: "user", content: text }], ...over }),
  plain: (content) => ({ output: { message: { role: "assistant", content: [{ text: content }] } }, stopReason: "end_turn", usage: { inputTokens: 1, outputTokens: 3 } }),
  path: "/model/us.amazon.nova-lite-v1%3A0/converse-stream",
});
