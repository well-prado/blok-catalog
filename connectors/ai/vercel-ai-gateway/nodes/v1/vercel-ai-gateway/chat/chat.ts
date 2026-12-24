// vercel-ai-gateway/chat@1: Asks a model for the next message; its id starts with the provider: anthropic/...,
// openai/...
import { call, type Ctx } from "../lib/client.ts";
import { chatBody, chatOutput, type ChatInput, type ChatOutput } from "../lib/chat.ts";

type Input = ChatInput;
type Output = ChatOutput;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/chat/completions", { json: chatBody(input) });
  return { ...chatOutput(data, input), model: data.model };
}
