// The one place the qdrant nodes talk HTTP to Qdrant (REST API), plus the metadata and id rules both nodes share.
// Every failure becomes one of the contracts' codes; no message carries the API key or the URL.
import { createHash } from "node:crypto";

export type Scalar = string | number | boolean;
export type Filter = Record<string, Scalar | string[]>;
export type Metadata = Record<string, unknown>; // any JSON value, as Qdrant keeps it
export type Conn = { apiBase?: string; apiKey?: string };
export type Ctx = { connections?: { qdrant?: Conn } };

export const settings = { timeoutMs: 10_000 }; // tests shorten it
export const ID_KEY = "_blokId"; // the payload key that keeps the item's own string id

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A fixed namespace for the version 5 UUIDs (RFC 4122 §4.3) of ids that are not UUIDs already.
const NAMESPACE = Buffer.from("6f1d3c52a1e84c0b9d0e6a7b2c4f8e10", "hex");

// Qdrant takes only an unsigned integer or a UUID as a point id. A UUID id is kept (lower case); any other string maps
// to the same version 5 UUID every time, so an upsert stays idempotent by the app's own id.
export function pointId(id: string): string {
  if (UUID.test(id)) return id.toLowerCase();
  const h = createHash("sha1").update(NAMESPACE).update(id, "utf8").digest();
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

const isScalar = (v: unknown): v is Scalar => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
export const isValue = (v: unknown): v is Scalar | string[] => isScalar(v) || (Array.isArray(v) && v.every((s) => typeof s === "string"));
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function checkVector(v: unknown, what: string): number[] {
  if (!Array.isArray(v) || !v.length || !v.every((n) => typeof n === "number" && Number.isFinite(n)))
    throw fail("invalid_input", `${what} must be a non-empty list of finite numbers`);
  return v;
}

// What JSON can say, down to the last field: anything else would reach Qdrant as something it was not.
const isJson = (v: unknown): boolean => v === null || isScalar(v) || (Array.isArray(v) ? v.every(isJson) : isObject(v) && Object.values(v).every(isJson));

export function checkMetadata(m: unknown, what: string): Metadata {
  if (m === undefined) return {};
  if (!isObject(m)) throw fail("invalid_input", `${what} must be an object`);
  for (const [k, v] of Object.entries(m)) {
    if (!k) throw fail("invalid_input", `${what} has an empty key`);
    if (!isJson(v)) throw fail("invalid_input", `${what}.${k} must be a JSON value`);
  }
  return m;
}

// A payload read back, without the id key.
export function toMetadata(payload: unknown): Metadata {
  const out: Metadata = {};
  if (!isObject(payload)) return out;
  for (const [k, v] of Object.entries(payload)) if (k !== ID_KEY) out[k] = v;
  return out;
}

export function qdrant(ctx: Ctx) {
  const conn = ctx.connections?.qdrant;
  if (!conn?.apiBase) throw new Error("the qdrant connection has no apiBase field");
  const base = conn.apiBase.replace(/\/+$/, "");
  const key = conn.apiKey;
  const scrub = (s: string) => (key ? s.split(key).join("***") : s);

  return async function call(method: string, path: string, body: unknown): Promise<any> {
    let res: Response;
    let text: string;
    try {
      res = await fetch(base + path, {
        method,
        headers: { "content-type": "application/json", ...(key ? { "api-key": key } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(settings.timeoutMs),
      });
      text = await res.text();
    } catch (e: any) {
      // Never the error's own message: it can carry the URL.
      if (e?.name === "TimeoutError") throw fail("timeout", `Qdrant did not answer within ${settings.timeoutMs} ms`);
      throw fail("upstream_unavailable", `Qdrant could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
    }
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {}
    if (res.ok && json?.result != null) return json.result;
    const said = scrub(`HTTP ${res.status}: ${typeof json?.status?.error === "string" ? json.status.error : res.ok ? "an answer without a result" : "no message"}`);
    const s = res.status;
    if (s === 401) throw fail("unauthorized", `Qdrant refused the API key (HTTP 401)`);
    if (s === 403) throw fail("forbidden", said);
    if (s === 404) throw fail("not_found", said);
    if (s === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
    if (s >= 400 && s < 500 && s !== 408) throw fail("invalid_input", said);
    throw fail("upstream_unavailable", said);
  };
}

// The connector's equality filter as Qdrant's: every key must match (`a.b` is the field b inside a); a list matches any of its values; a fraction
// (Qdrant's match takes only integers, strings and booleans) is a closed range on that one number.
export function toFilter(filter: unknown): unknown {
  if (filter === undefined) return undefined;
  if (!isObject(filter)) throw fail("invalid_input", "filter must be an object");
  const must = Object.entries(filter as Filter).map(([key, v]) => {
    if (!key) throw fail("invalid_input", "filter has an empty key");
    if (!isValue(v)) throw fail("invalid_input", `filter.${key} must be a string, a finite number, a boolean or a list of strings`);
    if (Array.isArray(v)) {
      if (!v.length) throw fail("invalid_input", `filter.${key} must list at least one value`);
      return { key, match: { any: v } };
    }
    if (typeof v === "number" && !Number.isInteger(v)) return { key, range: { gte: v, lte: v } };
    return { key, match: { value: v } };
  });
  return must.length ? { must } : undefined;
}
