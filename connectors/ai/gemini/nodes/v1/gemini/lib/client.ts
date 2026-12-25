// The one place the gemini nodes talk HTTP to the Gemini API. `call` POSTs to {apiBase}/{model}:{method} and answers
// the JSON, or throws a common code (STANDARD.md) with `retryable` set. The key travels only in the x-goog-api-key
// header, never in the URL, and no message carries it.
import type { Pieces } from "./stream";

export type Conn = { apiKey?: string; apiBase?: string };
export type Ctx = { connections?: { gemini?: Conn } };

const RETRYABLE = new Set(["rate_limited", "upstream_unavailable"]);
// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, retryable: RETRYABLE.has(code), ...waitOf(code, message) });

// "gemini-3.8-flash" as the API's resource name, models/gemini-3.8-flash; a models/ or tunedModels/ prefix is kept.
export const modelPath = (model: string) => (model.includes("/") ? model : `models/${model}`);

// The common code for an answer that is not a result. Gemini answers a wrong key with 400 INVALID_ARGUMENT.
function codeFor(status: number, err: any): string {
  const reasons = JSON.stringify(err?.details ?? []);
  if (/API_KEY_INVALID|API key not valid|API_KEY_EXPIRED/.test(`${reasons} ${err?.message}`) || status === 401) return "unauthorized";
  if (status === 429) return "rate_limited";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status >= 400 && status < 500 && status !== 408) return "invalid_input";
  return "upstream_unavailable"; // 408, 5xx (503 overloaded), 529
}

export async function call(ctx: Ctx, model: string, method: string, body: unknown, timeoutMs: number, pieces?: Pieces): Promise<any> {
  const conn = ctx.connections?.gemini;
  if (!conn?.apiKey) throw fail("unauthorized", "the gemini connection has no apiKey field");
  const apiKey = conn.apiKey;
  const base = (conn.apiBase ?? "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
  const lost = (e: any) =>
    e?.name === "TimeoutError"
      ? fail("timeout", `Gemini did not answer in ${timeoutMs / 1000} s`)
      : fail("upstream_unavailable", `Gemini did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  let res: Response;
  let text = "";
  let coming = false; // in pieces
  try {
    res = await fetch(`${base}/${model}:${method}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    coming = pieces !== undefined && res.ok && !/^application\/json\b/i.test(res.headers.get("content-type") ?? "");
    if (!coming) text = await res.text();
  } catch (e) {
    throw lost(e);
  }
  let json: any = null;
  if (coming) json = await pieces!.read(res, lost);
  else
    try {
      json = JSON.parse(text);
    } catch {}
  if (res.ok && json && !(coming && json.error)) {
    if (!coming) await pieces?.whole(json);
    return json;
  }
  const err = json?.error ?? {};
  const status = coming ? Number(err.code) || 500 : res.status;
  const said = `HTTP ${status} ${err.status ?? err.code ?? ""}: ${typeof err.message === "string" ? err.message : "no message"}`
    .split(apiKey)
    .join("***");
  const code = codeFor(status, err);
  if (code !== "rate_limited") throw fail(code, said);
  const hint = res.headers.get("retry-after") ?? err.details?.find?.((d: any) => d?.retryDelay)?.retryDelay;
  throw fail(code, `${said} (retry after ${parseFloat(hint) || "?"} s)`);
}
