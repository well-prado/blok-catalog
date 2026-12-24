// The bluesky nodes' one call to Bluesky: the credential from the step's `bluesky` connection, a timeout, and its
// refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
import { createHash } from "node:crypto";

export type Conn = { identifier?: string; appPassword?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { bluesky?: Conn } };
export type Send = {
  query?: Record<string, unknown>; // undefined values are left out
  json?: unknown;
  form?: Record<string, unknown>;
  body?: BodyInit;
  headers?: Record<string, string>;
  write?: boolean; // the service takes no idempotency key: a lost answer may hide a write that happened
};
export type Answer = { status: number; headers: Headers; bytes: Uint8Array; data: any };

const TIMEOUT_MS = 30_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function connection(ctx: Ctx): Conn {
  const conn = ctx.connections?.bluesky;
  if (!conn?.identifier) throw new Error("the bluesky connection has no identifier field");
  if (!conn?.appPassword) throw new Error("the bluesky connection has no appPassword field");
  return conn;
}

// A refused request's HTTP status as the catalog's common code.
const refusedCode = (status: number) =>
  status === 400 || status === 413 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 402 ? "provider_rejected"
  : status === 403 ? "forbidden"
  : status === 404 || status === 410 ? "not_found"
  : status === 409 || status === 412 ? "conflict"
  : status === 429 ? "rate_limited"
  : status >= 500 || status === 408 ? "upstream_unavailable"
  : "provider_rejected";

// A list goes as the same name again and again.
const pairs = (o: Record<string, unknown> = {}) =>
  new URLSearchParams(Object.entries(o).flatMap(([k, v]) => ([v].flat().filter((x) => x !== undefined && x !== null).map((x) => [k, String(x)]))));

const parse = (bytes: Uint8Array): any => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null; // not JSON: a file, an empty answer, or a proxy's HTML page
  }
};

// Bluesky allows few sign-ins (300 a day), so one serves this process until shortly before it ends.
const LOGIN = "/xrpc/com.atproto.server.createSession";
const sessions = new Map<string, { did: string; handle: string; token: string; until: number }>();
const keyOf = (conn: Conn) => createHash("sha256").update(JSON.stringify([conn.apiBase, conn.identifier, conn.appPassword])).digest("hex");
export async function session(ctx: Ctx) {
  const key = keyOf(connection(ctx));
  const known = sessions.get(key);
  if (known && known.until > Date.now()) return known;
  const { data } = await call(ctx, "POST", LOGIN, { json: { identifier: connection(ctx).identifier, password: connection(ctx).appPassword } });
  const exp = parse(Buffer.from(String(data.accessJwt).split(".")[1] ?? "", "base64url"))?.exp ?? 0;
  const fresh = { did: data.did, handle: data.handle, token: data.accessJwt, until: exp * 1000 - 60_000 };
  sessions.set(key, fresh);
  return fresh;
}

// The protocol answers 400 for most refusals, and its error names which one.
const refused = (conn: Conn, data: any): string | null => {
  if (data?.error === "ExpiredToken" || data?.error === "InvalidToken") {
    sessions.delete(keyOf(conn)); // the next call signs in again
    return "unauthorized";
  }
  return data?.error === "RecordNotFound" || data?.message === "Profile not found" ? "not_found" : null;
};

// at://<did>/<collection>/<record key>
export function parts(uri: string) {
  const [, repo, collection, rkey] = /^at:\/\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(uri) ?? [];
  if (!repo || !collection || !rkey) throw fail("invalid_input", "not the at:// address of a post");
  return { repo, collection, rkey };
}
export const webUrl = (who: string, uri: string) => `https://bsky.app/profile/${who}/post/${uri.split("/").at(-1)}`;

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? "https://bsky.social").replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { accept: "application/json" };
  let body = send.body;
  if (send.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(send.json);
  } else if (send.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = pairs(send.form).toString();
  }
  if (path !== LOGIN) headers.authorization = `Bearer ${(await session(ctx)).token}`;
  const maybe = send.write ? "; the write may have happened" : "";
  for (let tries = 1; ; tries++) {
    let res: Response;
    let bytes: Uint8Array;
    try {
      res = await fetch(`${base}${path}${query ? `?${query}` : ""}`, {
        method,
        headers: { ...headers, ...send.headers },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch (e: any) {
      // Never the error's own message: it can carry the URL.
      throw fail("upstream_unavailable", `Bluesky did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
    }
    // A 429 did nothing, so one short wait is safe even for a write that may not be sent twice.
    const wait = Number(res.headers.get("retry-after") ?? NaN);
    if (res.status === 429 && tries === 1 && wait <= 5) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const data = parse(bytes);
    const code = refused(conn, data) ?? (res.ok ? null : refusedCode(res.status));
    if (!code) return { status: res.status, headers: res.headers, bytes, data };
    let said = String((data?.message ?? data?.error) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.appPassword]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
