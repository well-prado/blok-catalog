// deepseek/chat@1: Asks a DeepSeek model for the next message. A schema goes in words with JSON mode, since
// DeepSeek has no json_schema format: check json before trusting it.
import { call, type Ctx } from "../lib/client.ts";
import { inPieces, STREAMED, type Write } from "../lib/stream.ts";
import { chatBody, chatOutput, type ChatInput, type ChatOutput } from "../lib/chat.ts";

type Input = ChatInput;
type Output = ChatOutput;

export default async function execute(input: Input, ctx: Ctx & { write?: Write }): Promise<Output> {
  const body = chatBody(input);
  const json = ctx.write ? { ...body, ...STREAMED } : body;
  const { data } = await call(ctx, "POST", "/chat/completions", { json, pieces: inPieces(ctx.write) });
  return { ...chatOutput(data, input), model: data.model };
}
