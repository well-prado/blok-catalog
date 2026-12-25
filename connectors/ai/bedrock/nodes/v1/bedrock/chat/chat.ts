// bedrock/chat@1: Asks a model on Bedrock for the next message (Converse). A schema works on the models that
// support structured output.
import { call, type Ctx } from "../lib/client.ts";
import { inPieces, type Write } from "../lib/stream.ts";
import { chatBody, chatOutput, type ChatInput, type ChatOutput } from "../lib/chat.ts";

type Input = ChatInput;
type Output = ChatOutput;

export default async function execute(input: Input, ctx: Ctx & { write?: Write }): Promise<Output> {
  const path = `/model/${encodeURIComponent(input.model)}/${ctx.write ? "converse-stream" : "converse"}`;
  const { data } = await call(ctx, "POST", path, { json: chatBody(input), pieces: inPieces(ctx.write) });
  return chatOutput(data, input);
}
