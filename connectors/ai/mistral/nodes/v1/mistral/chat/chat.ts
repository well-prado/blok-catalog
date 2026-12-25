// mistral/chat@1: Asks a Mistral model for the next message.
import { call, type Ctx } from "../lib/client.ts";
import { inPieces, type Write } from "../lib/stream.ts";
import { chatBody, chatOutput, type ChatInput, type ChatOutput } from "../lib/chat.ts";

type Input = ChatInput;
type Output = ChatOutput;

export default async function execute(input: Input, ctx: Ctx & { write?: Write }): Promise<Output> {
  const body = chatBody(input);
  // Mistral sends the usage with the last piece, unasked.
  const json = ctx.write ? { ...body, stream: true } : body;
  const { data } = await call(ctx, "POST", "/chat/completions", { json, pieces: inPieces(ctx.write) });
  return { ...chatOutput(data, input), model: data.model };
}
