// gemini/generate@1: one Gemini generateContent call (POST {apiBase}/models/{model}:generateContent). The key comes
// only from the step's `gemini` connection and travels only in the x-goog-api-key header, never in the URL. The call
// changes nothing outside itself, so a restarted step simply asks again.

type Input = {
  model: string;
  prompt?: string;
  contents?: unknown[];
  systemInstruction?: string;
  maxTokens?: number;
  jsonSchema?: Record<string, unknown>;
};
type Conn = { apiKey?: string; apiBase?: string };
type Ctx = { connections?: { gemini?: Conn } };
type Output = { text: string; json?: unknown; finishReason: string; usage: { inputTokens: number; outputTokens: number } };

const TIMEOUT_MS = 300_000; // a long reply takes minutes; a contract timeoutMs, when the app sets one, cuts it first

const fail = (code: string, message: string, retryable: boolean) => Object.assign(new Error(message), { code, retryable });

// POSTs to {apiBase}/{model}:{method} and answers its JSON, or throws the declared code for what went wrong.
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
  const res = await call({ ...conn, apiKey: conn.apiKey }, model, "generateContent", {
    contents: input.contents ?? (input.prompt === undefined ? undefined : [{ role: "user", parts: [{ text: input.prompt }] }]),
    systemInstruction: input.systemInstruction === undefined ? undefined : { parts: [{ text: input.systemInstruction }] },
    generationConfig: {
      maxOutputTokens: input.maxTokens,
      ...(input.jsonSchema ? { responseMimeType: "application/json", responseJsonSchema: input.jsonSchema } : {}),
    },
  });
  const candidate = res.candidates?.[0];
  const blocked = res.promptFeedback?.blockReason;
  if (!candidate) throw fail("gemini_refused", `Gemini blocked the prompt (${blocked ?? "no candidate"})`, false);
  const u = res.usageMetadata ?? {};
  const out: Output = {
    text: (candidate.content?.parts ?? []).filter((p: any) => typeof p?.text === "string" && !p.thought).map((p: any) => p.text).join(""),
    finishReason: String(candidate.finishReason ?? "unknown"),
    usage: { inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) },
  };
  if (input.jsonSchema && out.text) {
    try {
      out.json = JSON.parse(out.text);
    } catch {} // cut by maxTokens: finishReason says so, and text keeps what came
  }
  return out;
}
