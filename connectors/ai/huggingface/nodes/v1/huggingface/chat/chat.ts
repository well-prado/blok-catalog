// huggingface/chat@1: Asks an open model for the next message. A suffix on the model picks the provider: :fastest,
// :cheapest or a provider's name.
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
