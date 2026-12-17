// gemini/embed@1: one Gemini embedContent call (POST {apiBase}/models/{model}:embedContent) for one text. The key comes
// only from the step's `gemini` connection and travels only in the x-goog-api-key header. Nothing changes outside the call.

type Input = { model: string; text: string };
type Conn = { apiKey?: string; apiBase?: string };
type Ctx = { connections?: { gemini?: Conn } };
type Output = { vector: number[]; usage?: { inputTokens: number } };

const TIMEOUT_MS = 120_000;

const fail = (code: string, message: string, retryable: boolean) => Object.assign(new Error(message), { code, retryable });

// POSTs to {apiBase}/{model}:{method} and answers its JSON, or throws the declared code (same as gemini/generate@1).
async function call(conn: Conn & { apiKey: string }, model: string, method: string, body: unknown): Promise<any> {
  const base = (conn.apiBase ?? "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/${model}:${method}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": conn.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("gemini_unreachable", `Gemini did not answer (${e?.code ?? e?.name})`, true);
  }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.ok && json) return json;
  const err = json?.error ?? {};
  const said = `HTTP ${res.status} ${err.status ?? err.code ?? ""}: ${typeof err.message === "string" ? err.message : "no message"}`
    .split(conn.apiKey)
    .join("***");
  if (res.status === 429) {
    const hint = res.headers.get("retry-after") ?? err.details?.find?.((d: any) => d?.retryDelay)?.retryDelay;
    throw fail("gemini_rate_limited", `${said} (retry after ${parseFloat(hint) || "?"} s)`, true);
  }
  if (res.status === 503 || res.status === 529) throw fail("gemini_overloaded", said, true);
  if (res.status >= 400 && res.status < 500 && res.status !== 408) throw fail("gemini_refused", said, false);
  throw fail("gemini_unreachable", said, true);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.gemini;
  if (!conn?.apiKey) throw new Error("the gemini connection has no apiKey field");
  const model = input.model.includes("/") ? input.model : `models/${input.model}`;
  const res = await call({ ...conn, apiKey: conn.apiKey }, model, "embedContent", { model, content: { parts: [{ text: input.text }] } });
  const tokens = res.usageMetadata?.promptTokenCount;
  return { vector: res.embedding?.values ?? [], ...(typeof tokens === "number" ? { usage: { inputTokens: tokens } } : {}) };
}
