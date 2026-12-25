// ollama/chat@1: Asks a model on an Ollama server for the next message. A schema constrains the reply.
import { call, type Ctx } from "../lib/client.ts";
import { inPieces, type Write } from "../lib/stream.ts";
import { chatBody, chatOutput, type ChatInput, type ChatOutput } from "../lib/chat.ts";

type Input = ChatInput;
type Output = ChatOutput;

export default async function execute(input: Input, ctx: Ctx & { write?: Write }): Promise<Output> {
  const { data } = await call(ctx, "POST", "/api/chat", {
    json: { ...chatBody(input), stream: ctx.write !== undefined },
    pieces: inPieces(ctx.write),
  });
  return { ...chatOutput(data, input), model: data.model };
}
