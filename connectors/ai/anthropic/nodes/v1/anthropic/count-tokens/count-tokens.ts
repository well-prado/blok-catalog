// anthropic/count-tokens@1: how many input tokens a Messages request would use (POST /v1/messages/count_tokens),
// for the same model, system, messages and tools anthropic/message@2 takes. Free to call; changes nothing.
import { claudeMessages, claudeSystem, claudeTools, postClaude, type Conn, type Message, type Tool } from "../lib/messages-v2";

type Input = { model: string; system?: string; messages: Message[]; tools?: Tool[]; timeoutMs?: number };
type Ctx = { connections?: { anthropic?: Conn } };

export default async function execute(input: Input, ctx: Ctx): Promise<{ inputTokens: number }> {
  const conn = ctx.connections?.anthropic;
  if (!conn?.apiKey) throw new Error("the anthropic connection has no apiKey field");
  const res = await postClaude(
    "/v1/messages/count_tokens",
    conn,
    { model: input.model, system: claudeSystem(input.system, false), messages: claudeMessages(input.messages), tools: claudeTools(input.tools) },
    input.timeoutMs ?? 60_000,
  );
  return { inputTokens: Number(res.input_tokens ?? 0) };
}
