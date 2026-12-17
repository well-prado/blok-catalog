// openai/embed@1: OpenAI Embeddings (POST {apiBase}/embeddings) for one text or a list, on OpenAI or any
// OpenAI-compatible provider. The key comes only from the step's `openai` connection. Nothing changes outside the call.

type Input = { model: string; input: string | string[] };
type Conn = { apiKey?: string; apiBase?: string; organization?: string };
type Ctx = { connections?: { openai?: Conn } };
type Output = { vectors: number[][]; usage: { inputTokens: number } };

const TIMEOUT_MS = 120_000;

const fail = (code: string, message: string, retryable: boolean) => Object.assign(new Error(message), { code, retryable });

// POSTs to the API and answers its JSON, or throws the declared code for what went wrong (same as openai/chat@1).
async function post(conn: Conn & { apiKey: string }, path: string, body: unknown): Promise<any> {
  const base = (conn.apiBase ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${conn.apiKey}`,
        ...(conn.organization ? { "openai-organization": conn.organization } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("openai_unreachable", `OpenAI did not answer (${e?.code ?? e?.name})`, true);
  }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.ok && json) return json;
  const err = json?.error ?? {};
  // A 401 message echoes part of the key: never pass it on.
  const message = res.status === 401 ? "the API key was refused" : typeof err.message === "string" ? err.message : "no message";
  const said = `HTTP ${res.status} ${err.code ?? err.type ?? ""}: ${message}`.split(conn.apiKey).join("***");
  if (res.status === 429 && !/quota|credit|spend|usage_limit/.test(`${err.type} ${err.code}`))
    throw fail("openai_rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`, true);
  if (res.status === 503 || res.status === 529) throw fail("openai_overloaded", said, true);
  if (res.status >= 400 && res.status < 500 && res.status !== 408) throw fail("openai_refused", said, false);
  throw fail("openai_unreachable", said, true);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.openai;
  if (!conn?.apiKey) throw new Error("the openai connection has no apiKey field");
  const res = await post({ ...conn, apiKey: conn.apiKey }, "/embeddings", {
    model: input.model,
    input: input.input,
    encoding_format: "float",
  });
  const vectors: number[][] = [];
  for (const item of res.data ?? []) vectors[item.index] = item.embedding;
  return { vectors, usage: { inputTokens: res.usage?.prompt_tokens ?? 0 } };
}
