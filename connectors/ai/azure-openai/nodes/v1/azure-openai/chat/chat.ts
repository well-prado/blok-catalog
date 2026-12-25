// azure-openai/chat@1: one Chat Completions call on an Azure OpenAI deployment (llm/chat@1). The key comes only from
// the step's `azure-openai` connection. The call changes nothing outside itself, so a restarted step asks again.
import { azure, type AzureConn } from "../lib/azure";
import type { Write } from "../lib/stream";
import { chatBody, chatOutput, postJson, type ChatInput, type ChatOutput } from "../lib/openai-chat";

type Input = ChatInput & { deployment?: string; apiVersion?: string };
type Ctx = { connections?: { "azure-openai"?: AzureConn }; write?: Write };

export default async function execute(input: Input, ctx: Ctx): Promise<ChatOutput> {
  const { url, headers, secret } = azure(ctx, input.deployment ?? input.model, "chat/completions", input.apiVersion);
  const res = await postJson(url, headers, chatBody(input, { model: false }), {
    service: "Azure OpenAI",
    secret,
    timeoutMs: input.timeoutMs,
    write: ctx.write,
  });
  return chatOutput(res, input);
}
