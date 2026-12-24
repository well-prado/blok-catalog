// groq/chat@1: Asks a model Groq serves for the next message. A schema is sent as a best-effort json_schema
// (strict works on few models): json is there when the reply parses.
import { call, type Ctx } from "../lib/client.ts";
import { chatBody, chatOutput, type ChatInput, type ChatOutput } from "../lib/chat.ts";

type Input = ChatInput;
type Output = ChatOutput;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/chat/completions", { json: chatBody(input) });
  return { ...chatOutput(data, input), model: data.model };
}
