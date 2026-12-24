// The one place the clerk nodes talk to Clerk's Backend API (https://api.clerk.com/v1, `Authorization: Bearer
// {secretKey}`): `clerk(ctx)` reads the connection and answers `get(path)`, which returns the JSON body or throws one of
// the contracts' common error codes. Also the JWKS cache and the RS256 check verify-session uses. Never put the secret
// key in an error message.
import { createHash, createPublicKey, verify } from "node:crypto";

export type Conn = { secretKey?: string; publishableKey?: string; apiBase?: string };
export type Ctx = { connections?: { clerk?: Conn } };

const TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function codeFor(status: number) {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

export function clerk(ctx: Ctx) {
  const conn = ctx.connections?.clerk;
  if (!conn?.secretKey) throw fail("unauthorized", "the clerk connection has no secretKey field");
  const base = (conn.apiBase ?? "https://api.clerk.com").replace(/\/+$/, "");
  const secretKey = conn.secretKey;
  const get = async (path: string): Promise<any> => {
    let res: Response;
    let text: string;
    try {
      res = await fetch(`${base}/v1${path}`, {
        headers: { authorization: `Bearer ${secretKey}`, accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Clerk did not answer in ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `Clerk did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
    }
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {}
    if (res.ok && body && typeof body === "object") return body;
    const first = Array.isArray(body?.errors) ? body.errors[0] : null;
    const said = first ? [first.code, first.long_message ?? first.message].filter(Boolean).join(": ") : `HTTP ${res.status}`;
    throw fail(res.ok ? "upstream_unavailable" : codeFor(res.status), said);
  };
  // A cache key that does not hold the secret itself.
  const cacheKey = `${base}|${createHash("sha256").update(secretKey).digest("hex").slice(0, 16)}`;
  return { get, cacheKey, publishableKey: conn.publishableKey };
}

// pk_test_<base64 of "<frontend api host>$"> → https://<host>, the iss of the instance's session tokens.
export function issuerOf(publishableKey: string): string | null {
  const m = /^pk_(?:test|live)_(.+)$/.exec(publishableKey.trim());
  if (!m) return null;
  const host = Buffer.from(m[1]!, "base64").toString("utf8").replace(/\$$/, "");
  return /^[a-z0-9.-]+$/i.test(host) ? `https://${host}` : null;
}

export type Jws = { header: any; payload: any; signingInput: string; signature: Buffer };

export function decodeJws(token: string): Jws | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0]!, "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8"));
    if (!header || typeof header !== "object" || !payload || typeof payload !== "object") return null;
    return { header, payload, signingInput: `${parts[0]}.${parts[1]}`, signature: Buffer.from(parts[2]!, "base64url") };
  } catch {
    return null;
  }
}

export function verifyRs256(jws: Jws, jwk: any): boolean {
  if (jws.header.alg !== "RS256" || jwk?.kty !== "RSA" || (jwk.alg && jwk.alg !== "RS256")) return false;
  try {
    return verify("sha256", Buffer.from(jws.signingInput), createPublicKey({ key: jwk, format: "jwk" }), jws.signature);
  } catch {
    return false;
  }
}

// The instance's JWKS, cached per connection for an hour. A kid the cache does not know fetches it again (a rotated
// key), at most once a minute per connection.
const JWKS_TTL_MS = 60 * 60_000;
const REFETCH_MS = 60_000;
const jwksCache = new Map<string, { keys: any[]; at: number }>();

export function forgetJwks() {
  jwksCache.clear();
}

export async function keyFor(c: ReturnType<typeof clerk>, kid: unknown): Promise<any | null> {
  const now = Date.now();
  let hit = jwksCache.get(c.cacheKey);
  const find = () => hit?.keys.find((k) => k?.kid === kid) ?? null;
  if (hit && now - hit.at < JWKS_TTL_MS && (find() || now - hit.at < REFETCH_MS)) return find();
  const body = await c.get("/jwks");
  hit = { keys: Array.isArray(body?.keys) ? body.keys : [], at: now };
  jwksCache.set(c.cacheKey, hit);
  return find();
}
