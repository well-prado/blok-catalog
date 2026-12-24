// anthropic/message@1: one Claude Messages API call (POST {apiBase}/v1/messages); implements llm/chat@1. The key comes
// only from the step's `anthropic` connection. The call changes nothing outside itself, so a restarted step simply
// asks again. API version 2026-10-21 refuses temperature, top_p and top_k on every model, so this node takes none.

type Input = {
  model: string;
  system?: string;
  messages: { role: "user" | "assistant"; content: unknown }[];
  maxTokens: number;
};
type Ctx = { connections?: { anthropic?: { apiKey?: string; apiBase?: string } } };
type Usage = { inputTokens: number; outputTokens: number; input: number; output: number };
type Output = { text: string; stopReason: string; usage: Usage };

const API_VERSION = "2026-10-21";
const TIMEOUT_MS = 300_000; // a long reply takes minutes; a contract timeoutMs, when the app sets one, cuts it first
const RETRYABLE = new Set(["rate_limited", "upstream_unavailable"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, retryable: RETRYABLE.has(code), ...waitOf(code, message) });

// The common code (STANDARD.md) for an answer that is not a message.
function codeFor(status: number, err: any): string {
  const kind = `${err?.type ?? ""} ${err?.details?.error_code ?? ""}`;
  if (status === 429) return /spend|credit|quota|billing/.test(kind) ? "quota_exceeded" : "rate_limited";
  if (status === 402 || /billing_error/.test(kind)) return "quota_exceeded";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status >= 400 && status < 500 && status !== 408) return "invalid_input";
  return "upstream_unavailable"; // 408, 5xx, 529 overloaded
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.anthropic;
  if (!conn?.apiKey) throw fail("unauthorized", "the anthropic connection has no apiKey field");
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
    if (e?.name === "TimeoutError") throw fail("timeout", `The Claude API did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `The Claude API did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}

  if (res.ok && body) {
    const u = body.usage ?? {};
    const inputTokens = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    const outputTokens = u.output_tokens ?? 0;
    return {
      text: (body.content ?? []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join(""),
      stopReason: String(body.stop_reason ?? "unknown"),
      usage: { inputTokens, outputTokens, input: inputTokens, output: outputTokens },
    };
  }
  const err = body?.error ?? {};
  const said = `HTTP ${res.status} ${err.type ?? ""}: ${typeof err.message === "string" ? err.message : "no message"}`
    .split(conn.apiKey)
    .join("***");
  const code = codeFor(res.status, err);
  throw fail(code, code === "rate_limited" ? `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)` : said);
}
