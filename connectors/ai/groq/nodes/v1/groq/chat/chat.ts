// groq/chat@1: Asks a model Groq serves for the next message. A schema is sent as a best-effort json_schema
// (strict works on few models): json is there when the reply parses.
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
