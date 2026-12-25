// openrouter/chat@1: one OpenRouter Chat Completions call (llm/chat@1), any model it routes. The key comes only from
// the step's `openrouter` connection. The call changes nothing outside itself, so a restarted step asks again.
import type { Write } from "../lib/stream";
import { chatBody, chatOutput, postJson, type ChatInput, type ChatOutput, type ErrorInfo } from "../lib/openai-chat";

type Input = ChatInput & { models?: string[] };
type Conn = { apiKey?: string; apiBase?: string; referer?: string; title?: string };
type Ctx = { connections?: { openrouter?: Conn }; write?: Write };

// OpenRouter's own statuses: 402 is out of credits, 403 a moderation flag on the input.
const classify = (e: ErrorInfo) => (e.status === 402 ? "quota_exceeded" : e.status === 403 ? "provider_rejected" : undefined);

export default async function execute(input: Input, ctx: Ctx): Promise<ChatOutput & { model?: string }> {
  const conn = ctx.connections?.openrouter;
  if (!conn?.apiKey) throw new Error("the openrouter connection has no apiKey field");
  const base = (conn.apiBase ?? "https://openrouter.ai/api/v1").replace(/\/+$/, "");
  const headers: Record<string, string> = { authorization: `Bearer ${conn.apiKey}` };
  if (conn.referer) headers["HTTP-Referer"] = conn.referer;
  if (conn.title) headers["X-Title"] = conn.title;
  const body = { ...chatBody(input, { model: true }), ...(input.models?.length ? { models: input.models } : {}) };
  const res = await postJson(`${base}/chat/completions`, headers, body, {
    service: "OpenRouter",
    secret: conn.apiKey,
    timeoutMs: input.timeoutMs,
    classify,
    write: ctx.write,
  });
  const out: ChatOutput & { model?: string } = chatOutput(res, input);
  if (typeof res.model === "string") out.model = res.model;
  return out;
}
