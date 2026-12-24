// The one place the pinecone nodes talk HTTP to a Pinecone index's data plane, plus the metadata rules both nodes
// share. Every failure becomes one of the contracts' codes; no message carries the API key.

export type Scalar = string | number | boolean;
export type Metadata = Record<string, Scalar | string[]>;
export type Conn = { apiKey?: string; indexHost?: string; apiBase?: string };
export type Ctx = { connections?: { pinecone?: Conn } };

export const settings = { timeoutMs: 10_000 }; // tests shorten it
export const API_VERSION = "2025-10";

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

const isScalar = (v: unknown): v is Scalar => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
const isValue = (v: unknown): v is Scalar | string[] => isScalar(v) || (Array.isArray(v) && v.every((s) => typeof s === "string"));
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function checkVector(v: unknown, what: string): number[] {
  if (!Array.isArray(v) || !v.length || !v.every((n) => typeof n === "number" && Number.isFinite(n)))
    throw fail("invalid_input", `${what} must be a non-empty list of finite numbers`);
  return v;
}

// Pinecone's own metadata types: a string, a number, a boolean or a list of strings (no null, no nesting).
export function checkMetadata(m: unknown, what: string): Metadata {
  if (m === undefined) return {};
  if (!isObject(m)) throw fail("invalid_input", `${what} must be an object`);
  for (const [k, v] of Object.entries(m)) {
    if (!k) throw fail("invalid_input", `${what} has an empty key`);
    if (!isValue(v)) throw fail("invalid_input", `${what}.${k} must be a string, a finite number, a boolean or a list of strings`);
  }
  return m as Metadata;
}

export function toMetadata(m: unknown): Metadata {
  const out: Metadata = {};
  if (isObject(m)) for (const [k, v] of Object.entries(m)) if (k && isValue(v)) out[k] = v;
  return out;
}

// The namespace: `namespace` (Pinecone's word) or `collection` (the vector/* interfaces' word); none is the default.
export function namespaceOf(input: { namespace?: string; collection?: string }): string | undefined {
  const { namespace, collection } = input;
  if (namespace !== undefined && collection !== undefined && namespace !== collection)
    throw fail("invalid_input", "namespace and collection name the same thing: give one, or the same value");
  const ns = namespace ?? collection;
  return ns ? ns : undefined;
}

// The connector's equality filter as Pinecone's: a scalar is $eq, a list is $in; every field must match.
export function toFilter(filter: unknown): Record<string, unknown> | undefined {
  if (filter === undefined) return undefined;
  const f = checkMetadata(filter, "filter");
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (Array.isArray(v) && !v.length) throw fail("invalid_input", `filter.${k} must list at least one value`);
    out[k] = Array.isArray(v) ? { $in: v } : { $eq: v };
  }
  return Object.keys(out).length ? out : undefined;
}

export function pinecone(ctx: Ctx) {
  const conn = ctx.connections?.pinecone;
  const host = conn?.apiBase || conn?.indexHost;
  if (!host) throw new Error("the pinecone connection has no indexHost field");
  if (!conn?.apiKey) throw fail("unauthorized", "the pinecone connection has no apiKey");
  const key = conn.apiKey;
  const base = (/^https?:\/\//.test(host) ? host : `https://${host}`).replace(/\/+$/, "");
  const scrub = (s: string) => s.split(key).join("***");

  return async function post(path: string, body: unknown): Promise<any> {
    let res: Response;
    let text: string;
    try {
      res = await fetch(base + path, {
        method: "POST",
        headers: { "content-type": "application/json", "api-key": key, "x-pinecone-api-version": API_VERSION },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(settings.timeoutMs),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Pinecone did not answer within ${settings.timeoutMs} ms`);
      throw fail("upstream_unavailable", `Pinecone could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
    }
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {}
    if (res.ok && json) return json;
    // Two documented shapes: {code, message, details} and {error: {code, message}, status}.
    const message = json?.error?.message ?? json?.message;
    const said = scrub(`HTTP ${res.status}: ${typeof message === "string" ? message : res.ok ? "an unreadable answer" : "no message"}`);
    const s = res.status;
    if (s === 401) throw fail("unauthorized", "Pinecone refused the API key (HTTP 401)");
    if (s === 403) throw fail("forbidden", said);
    if (s === 404) throw fail("not_found", said);
    if (s === 429 && /month|quota|plan/i.test(said)) throw fail("quota_exceeded", said);
    if (s === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
    if (s >= 400 && s < 500 && s !== 408) throw fail("invalid_input", said);
    throw fail("upstream_unavailable", said);
  };
}
