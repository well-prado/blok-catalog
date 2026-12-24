// bedrock/chat@1: Asks a model on Bedrock for the next message (Converse). A schema works on the models that
// support structured output.
import { call, type Ctx } from "../lib/client.ts";
import { chatBody, chatOutput, type ChatInput, type ChatOutput } from "../lib/chat.ts";

type Input = ChatInput;
type Output = ChatOutput;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/model/${encodeURIComponent(input.model)}/converse`, { json: chatBody(input) });
  return chatOutput(data, input);
}
