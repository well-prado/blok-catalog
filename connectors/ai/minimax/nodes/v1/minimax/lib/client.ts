// The minimax nodes' one call to MiniMax: the credential from the step's `minimax` connection, a timeout, and its
// refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
import type { Pieces } from "./stream.ts";

export type Conn = { apiKey?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { minimax?: Conn } };
export type Send = {
  query?: Record<string, unknown>; // undefined values are left out
  json?: unknown;
  form?: Record<string, unknown>;
  body?: BodyInit;
  headers?: Record<string, string>;
  write?: boolean; // the service takes no idempotency key: a lost answer may hide a write that happened
  pieces?: Pieces; // the answer is asked for in pieces: how to read them
};
export type Answer = { status: number; headers: Headers; bytes: Uint8Array; data: any };

const TIMEOUT_MS = 300_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function connection(ctx: Ctx): Conn {
  const conn = ctx.connections?.minimax;
  if (!conn?.apiKey) throw new Error("the minimax connection has no apiKey field");
  return conn;
}

// A refused request's HTTP status as the catalog's common code.
const refusedCode = (status: number) =>
  status === 400 || status === 413 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 402 ? "quota_exceeded"
  : status === 403 ? "forbidden"
  : status === 404 || status === 410 ? "not_found"
  : status === 409 || status === 412 ? "conflict"
  : status === 429 ? "rate_limited"
  : status >= 500 || status === 408 ? "upstream_unavailable"
  : "provider_rejected";

const pairs = (o: Record<string, unknown> = {}) =>
  new URLSearchParams(Object.entries(o).flatMap(([k, v]) => (v === undefined || v === null ? [] : [[k, String(v)]])));

const parse = (bytes: Uint8Array): any => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null; // not JSON: a file, an empty answer, or a proxy's HTML page
  }
};

// MiniMax may answer a refusal with HTTP 200: what went wrong is in base_resp.
const CODES: Record<number, string> = {
  1001: "upstream_unavailable", 1002: "rate_limited", 1004: "unauthorized", 1008: "quota_exceeded", 1026: "provider_rejected", 1027: "provider_rejected", 1039: "rate_limited",
  1041: "rate_limited", 1042: "invalid_input", 2013: "invalid_input", 2014: "invalid_input", 2022: "not_found",
};
const classify = (status: number, data: any): string | undefined => {
  const code = data?.base_resp?.status_code;
  return code ? (CODES[code] ?? (status < 400 ? "upstream_unavailable" : undefined)) : undefined;
};

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? "https://api.minimax.io/v1").replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { authorization: `Bearer ${conn.apiKey}`, accept: send.pieces ? "*/*" : "application/json" };
  let body = send.body;
  if (send.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(send.json);
  } else if (send.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = pairs(send.form).toString();
  }
  const maybe = send.write ? "; the write may have happened" : "";
  // Never the error's own message: it can carry the URL.
  const lost = (e: any) =>
    e?.name === "TimeoutError"
      ? fail("timeout", "MiniMax did not answer in time")
      : fail("upstream_unavailable", `MiniMax did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  for (let tries = 1; ; tries++) {
    let res: Response;
    let bytes = new Uint8Array();
    let coming = false; // in pieces: a service that ignores the ask answers JSON
    try {
      res = await fetch(`${base}${path}${query ? `?${query}` : ""}`, {
        method,
        headers: { ...headers, ...send.headers },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      coming = send.pieces !== undefined && res.ok && !/^application\/json\b/i.test(res.headers.get("content-type") ?? "");
      if (!coming) bytes = new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      throw lost(e);
    }
    // A 429 did nothing, so one short wait is safe even for a write that may not be sent twice.
    const wait = Number(res.headers.get("retry-after") ?? NaN);
    if (res.status === 429 && tries === 1 && wait <= 5) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const data = coming ? await send.pieces!.read(res, lost) : parse(bytes);
    const code = classify(res.status, data) ?? (coming ? (data?.error ? "upstream_unavailable" : null) : res.ok ? null : refusedCode(res.status));
    if (!code && !coming) await send.pieces?.whole(data);
    if (!code) return { status: res.status, headers: res.headers, bytes, data };
    let said = String(((data?.base_resp?.status_code ? data.base_resp.status_msg : undefined) ?? data?.error?.message) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.apiKey]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
