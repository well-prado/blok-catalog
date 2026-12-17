// anthropic/message@1: one Claude Messages API call (POST {apiBase}/v1/messages). The key comes only from the step's
// `anthropic` connection. The call changes nothing outside itself, so a restarted step simply asks again.
// API version 2026-10-21 refuses temperature, top_p and top_k on every model, so this node takes none of them.

type Input = {
  model: string;
  system?: string;
  messages: { role: "user" | "assistant"; content: unknown }[];
  maxTokens: number;
};
type Ctx = { connections?: { anthropic?: { apiKey?: string; apiBase?: string } } };
type Output = { text: string; stopReason: string; usage: { inputTokens: number; outputTokens: number } };

const API_VERSION = "2026-10-21";
const TIMEOUT_MS = 300_000; // a long reply takes minutes; a contract timeoutMs, when the app sets one, cuts it first

const fail = (code: string, message: string, retryable: boolean) => Object.assign(new Error(message), { code, retryable });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.anthropic;
  if (!conn?.apiKey) throw new Error("the anthropic connection has no apiKey field");
  const base = (conn.apiBase ?? "https://api.anthropic.com").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": conn.apiKey, "anthropic-version": API_VERSION },
      body: JSON.stringify({ model: input.model, max_tokens: input.maxTokens, system: input.system, messages: input.messages }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("anthropic_unreachable", `The Claude API did not answer (${e?.code ?? e?.name})`, true);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}

  if (res.ok && body) {
    const u = body.usage ?? {};
    return {
      text: (body.content ?? []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join(""),
      stopReason: String(body.stop_reason ?? "unknown"),
      usage: {
        inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
        outputTokens: u.output_tokens ?? 0,
      },
    };
  }
  const err = body?.error ?? {};
  const said = `HTTP ${res.status} ${err.type ?? ""}: ${typeof err.message === "string" ? err.message : "no message"}`
    .split(conn.apiKey)
    .join("***");
  if (res.status === 429 && !/spend|credit|quota/.test(`${err.details?.error_code}`))
    throw fail("anthropic_rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`, true);
  if (res.status === 529 || res.status === 503) throw fail("anthropic_overloaded", said, true);
  if (res.status >= 400 && res.status < 500 && res.status !== 408) throw fail("anthropic_refused", said, false);
  throw fail("anthropic_unreachable", said, true);
}
