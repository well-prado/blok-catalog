// Shared by the gcs nodes: the connection, the access token (a service account's JWT traded at its token URI, kept a
// short while in this module), the call with its timeout, V4 URL signing, and Google's error answers mapped to the
// catalog's common codes (STANDARD.md).
import { createHash, createSign } from "node:crypto";

export type Conn = {
  bucket?: string;
  serviceAccountJson?: string;
  accessToken?: string;
  apiBase?: string;
  tokenUri?: string;
  timeoutMs?: number;
};
export type Ctx = { connections?: { gcs?: Conn } };
type Account = { email: string; privateKey: string; tokenUri: string };
export type Ready = { bucket: string; base: string; account?: Account; accessToken?: string; timeoutMs: number };

export const MAX_BYTES = 5 * 1024 * 1024; // STANDARD.md: 5 MB of data at most in contentBase64
export const SCOPE = "https://www.googleapis.com/auth/devstorage.read_write";
const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// The connection, checked. A missing or unreadable credential is `unauthorized`; a missing bucket is a setup mistake.
export function ready(ctx: Ctx): Ready {
  const c = ctx.connections?.gcs ?? {};
  if (!c.bucket) throw new Error("the gcs connection has no bucket field");
  const base = (c.apiBase ?? "https://storage.googleapis.com").replace(/\/+$/, "");
  const timeoutMs = c.timeoutMs ?? 30_000;
  if (!c.serviceAccountJson) {
    if (!c.accessToken) throw fail("unauthorized", "the gcs connection has neither serviceAccountJson nor accessToken");
    return { bucket: c.bucket, base, accessToken: c.accessToken, timeoutMs };
  }
  let sa: any;
  try {
    sa = typeof c.serviceAccountJson === "string" ? JSON.parse(c.serviceAccountJson) : c.serviceAccountJson;
  } catch {
    throw fail("unauthorized", "the gcs connection's serviceAccountJson is not JSON");
  }
  if (typeof sa?.client_email !== "string" || typeof sa?.private_key !== "string")
    throw fail("unauthorized", "the gcs connection's serviceAccountJson has no client_email or private_key");
  const tokenUri = c.tokenUri ?? (typeof sa.token_uri === "string" ? sa.token_uri : DEFAULT_TOKEN_URI);
  return { bucket: c.bucket, base, account: { email: sa.client_email, privateKey: sa.private_key, tokenUri }, timeoutMs };
}

export function checkKey(key: unknown): string {
  if (typeof key !== "string" || key.length < 1 || Buffer.byteLength(key) > 1024)
    throw fail("invalid_input", "key must be 1 to 1024 bytes");
  return key;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export function rsaSign(privateKey: string, data: string, encoding: "base64url" | "hex") {
  try {
    return createSign("RSA-SHA256").update(data).sign(privateKey, encoding);
  } catch {
    throw fail("unauthorized", "the service account's private_key cannot sign");
  }
}

async function fetching(url: string, init: RequestInit, what: string, timeoutMs: number) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Google did not answer ${what} in ${timeoutMs} ms`);
    throw fail("upstream_unavailable", `Google did not answer ${what} (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
}

// Tokens kept by this module, per account: a worker takes many requests at once, so concurrent steps share one
// in-flight exchange instead of each trading its own JWT. A token is kept for at most 30 minutes and dropped a few
// minutes before Google's expiry, or as soon as Google refuses it.
type Kept = { token: Promise<string>; until: number };
const tokens = new Map<string, Kept>();
const MAX_KEEP_MS = 30 * 60_000;

const cacheKey = (a: Account) => `${a.email}|${a.tokenUri}|${createHash("sha256").update(a.privateKey).digest("hex")}`;

async function exchange(a: Account, timeoutMs: number): Promise<{ token: string; expiresIn: number }> {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: a.email, scope: SCOPE, aud: a.tokenUri, iat: now, exp: now + 3600 }));
  const assertion = `${head}.${claims}.${rsaSign(a.privateKey, `${head}.${claims}`, "base64url")}`;
  const body = new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion });
  const res = await fetching(a.tokenUri, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body }, "the token exchange", timeoutMs);
  const json: any = await res.json().catch(() => null);
  if (res.ok && typeof json?.access_token === "string") return { token: json.access_token, expiresIn: Number(json.expires_in) || 3600 };
  const said = [json?.error, json?.error_description].filter(Boolean).join(": ") || `HTTP ${res.status}`;
  if (res.status === 429) throw fail("rate_limited", `Google's token exchange: ${said}`);
  if (res.status >= 500) throw fail("upstream_unavailable", `Google's token exchange: ${said}`);
  throw fail("unauthorized", `Google refused the service account (${said})`);
}

function accountToken(r: Ready & { account: Account }): Kept {
  const k = cacheKey(r.account);
  const kept = tokens.get(k);
  if (kept && kept.until > Date.now()) return kept;
  const entry: Kept = { until: Date.now() + MAX_KEEP_MS, token: Promise.resolve("") };
  entry.token = exchange(r.account, r.timeoutMs).then(
    ({ token, expiresIn }) => {
      entry.until = Math.min(entry.until, Date.now() + Math.max(0, expiresIn - 300) * 1000);
      return token;
    },
    (e) => {
      if (tokens.get(k) === entry) tokens.delete(k);
      throw e;
    },
  );
  tokens.set(k, entry);
  return entry;
}

// Forgets every kept token (tests).
export const forgetTokens = () => tokens.clear();

// One authorized call. A kept token Google refuses (401) is dropped and traded again once.
export async function call(r: Ready, url: string, init: RequestInit, what: string): Promise<Response> {
  const send = (token: string) =>
    fetching(url, { ...init, headers: { ...(init.headers as object), authorization: `Bearer ${token}` } }, what, r.timeoutMs);
  if (!r.account) return send(r.accessToken!);
  const a = { ...r, account: r.account };
  const kept = accountToken(a);
  const res = await send(await kept.token);
  if (res.status !== 401) return res;
  await res.body?.cancel();
  if (tokens.get(cacheKey(a.account)) === kept) tokens.delete(cacheKey(a.account));
  return send(await accountToken(a).token);
}

// Google answers {"error": {"code", "message", "errors": [{"reason"}]}}.
export async function failure(res: Response, what: string) {
  const json: any = await res.json().catch(() => null);
  const said = typeof json?.error?.message === "string" ? json.error.message : `HTTP ${res.status}`;
  const message = `Google Cloud Storage refused ${what}: ${said}`;
  const s = res.status;
  if (s === 429) return fail("rate_limited", message);
  if (s >= 500) return fail("upstream_unavailable", message);
  if (s === 401) return fail("unauthorized", message);
  if (s === 403) return fail("forbidden", message);
  if (s === 404) return fail("not_found", message);
  return fail("invalid_input", message);
}

// The bytes of a put: contentBase64 or body, exactly one, 5 MB at most.
export function payload(input: { contentBase64?: unknown; body?: unknown; contentType?: unknown }) {
  const { contentBase64: b64, body } = input;
  if ((b64 === undefined) === (body === undefined)) throw fail("invalid_input", "give exactly one of contentBase64 or body");
  let bytes: Buffer;
  if (b64 !== undefined) {
    if (typeof b64 !== "string" || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64))
      throw fail("invalid_input", "contentBase64 is not base64");
    bytes = Buffer.from(b64, "base64");
  } else {
    if (typeof body !== "string") throw fail("invalid_input", "body must be a string");
    bytes = Buffer.from(body, "utf8");
  }
  if (bytes.byteLength > MAX_BYTES) throw fail("invalid_input", `the object is ${bytes.byteLength} bytes; at most ${MAX_BYTES}`);
  const fallback = b64 !== undefined ? "application/octet-stream" : "text/plain; charset=utf-8";
  const contentType = typeof input.contentType === "string" && input.contentType ? input.contentType : fallback;
  return { bytes: new Uint8Array(bytes), contentType };
}

// RFC 3986 percent-encoding, as V4 signing wants it.
export const rfc3986 = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);

// A V4 signed URL (https://cloud.google.com/storage/docs/access-control/signing-urls-manually), signed here with the
// service account's private key: no request goes out.
export function signUrl(r: Ready & { account: Account }, p: { method: string; key: string; expiresIn: number; contentType?: string; now: Date }) {
  const origin = new URL(r.base);
  const stamp = p.now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z"); // 20261220T101500Z
  const scope = `${stamp.slice(0, 8)}/auto/storage/goog4_request`;
  const path = `/${rfc3986(r.bucket)}/${p.key.split("/").map(rfc3986).join("/")}`;
  const headers: [string, string][] = [["host", origin.host]];
  if (p.contentType) headers.unshift(["content-type", p.contentType]);
  const signedHeaders = headers.map(([k]) => k).join(";");
  const params: [string, string][] = [
    ["X-Goog-Algorithm", "GOOG4-RSA-SHA256"],
    ["X-Goog-Credential", `${r.account.email}/${scope}`],
    ["X-Goog-Date", stamp],
    ["X-Goog-Expires", String(p.expiresIn)],
    ["X-Goog-SignedHeaders", signedHeaders],
  ];
  const query = params.map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`).sort().join("&");
  const canonical = [p.method, path, query, headers.map(([k, v]) => `${k}:${v}\n`).join(""), signedHeaders, "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["GOOG4-RSA-SHA256", stamp, scope, createHash("sha256").update(canonical).digest("hex")].join("\n");
  return `${origin.protocol}//${origin.host}${path}?${query}&X-Goog-Signature=${rsaSign(r.account.privateKey, toSign, "hex")}`;
}
