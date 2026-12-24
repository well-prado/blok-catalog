// cohere/rerank@1: ranks documents by relevance to a query with a Cohere Rerank model (API v2, POST /v2/rerank).
// The key comes only from the step's `cohere` connection. Nothing changes outside the call, so a retry is safe.

type Input = { model: string; query: string; documents: string[]; topN?: number; maxTokensPerDoc?: number };
type Conn = { apiKey?: string; apiBase?: string };
type Ctx = { connections?: { cohere?: Conn } };
type Output = { results: { index: number; score: number }[]; usage: { searchUnits: number } };

export const settings = { timeoutMs: 30_000 }; // tests shorten it

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

function check(input: Input) {
  if (typeof input.model !== "string" || !input.model) throw fail("invalid_input", "model is required");
  if (typeof input.query !== "string" || !input.query) throw fail("invalid_input", "query must be a non-empty string");
  const docs = input.documents;
  if (!Array.isArray(docs) || !docs.length || docs.length > 1000 || !docs.every((d) => typeof d === "string"))
    throw fail("invalid_input", "documents must be a list of 1 to 1000 strings");
  for (const [k, v] of [["topN", input.topN], ["maxTokensPerDoc", input.maxTokensPerDoc]] as const)
    if (v !== undefined && (!Number.isInteger(v) || v < 1)) throw fail("invalid_input", `${k} must be a positive integer`);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.cohere;
  if (!conn?.apiKey) throw fail("unauthorized", "the cohere connection has no apiKey");
  check(input);
  const key = conn.apiKey;
  const base = (conn.apiBase ?? "https://api.cohere.com").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/v2/rerank`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: input.model,
        query: input.query,
        documents: input.documents,
        top_n: input.topN,
        max_tokens_per_doc: input.maxTokensPerDoc,
      }),
      signal: AbortSignal.timeout(settings.timeoutMs),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Cohere did not answer within ${settings.timeoutMs} ms`);
    throw fail("upstream_unavailable", `Cohere could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.ok && Array.isArray(json?.results)) {
    return {
      results: json.results.map((r: any) => ({ index: Number(r.index), score: Number(r.relevance_score) })),
      usage: { searchUnits: Number(json.meta?.billed_units?.search_units ?? 0) },
    };
  }
  const said = `HTTP ${res.status}: ${typeof json?.message === "string" ? json.message : res.ok ? "an answer without results" : "no message"}`.split(key).join("***");
  const s = res.status;
  if (s === 401 || s === 498) throw fail("unauthorized", `Cohere refused the API key (HTTP ${s})`);
  if (s === 402) throw fail("quota_exceeded", said);
  if (s === 403) throw fail("forbidden", said);
  if (s === 404) throw fail("not_found", said);
  if (s === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (s === 400 || s === 422) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", said);
}
