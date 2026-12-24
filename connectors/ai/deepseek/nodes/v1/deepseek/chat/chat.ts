// deepseek/chat@1: Asks a DeepSeek model for the next message. A schema goes in words with JSON mode, since
// DeepSeek has no json_schema format: check json before trusting it.
import { call, type Ctx } from "../lib/client.ts";
import { chatBody, chatOutput, type ChatInput, type ChatOutput } from "../lib/chat.ts";

type Input = ChatInput;
type Output = ChatOutput;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/chat/completions", { json: chatBody(input) });
  return { ...chatOutput(data, input), model: data.model };
}
