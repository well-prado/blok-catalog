// What the three oidc nodes share: the connection (an issuer or a preset), discovery and JWKS (cached in this module
// for a few minutes), the token endpoint call with its errors, and the id_token check.
import { ALGS, decodeJws, privateKeyOf, signEs256, verifyJws } from "./jose";

export type Conn = {
  preset?: string;
  issuer?: string;
  tenant?: string;
  clientId?: string;
  clientSecret?: string;
  teamId?: string;
  keyId?: string;
  privateKey?: string;
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
  jwksUri?: string;
};
export type Ctx = { connections?: { oidc?: Conn } };
export type Provider = Conn & { issuer: string; clientId: string };
export type Endpoints = { issuer: string; authorization_endpoint?: string; token_endpoint?: string; jwks_uri?: string };
export type Tokens = { accessToken: string; refreshToken?: string; idToken?: string; expiresIn?: number };

const TIMEOUT_MS = 10_000;
const CACHE_MS = 5 * 60_000;
const SKEW_S = 60;
export const APPLE = "https://appleid.apple.com";

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function presetIssuer(c: Conn): string {
  if (c.preset === "google") return "https://accounts.google.com";
  if (c.preset === "microsoft") return `https://login.microsoftonline.com/${c.tenant || "common"}/v2.0`;
  if (c.preset === "apple") return APPLE;
  throw new Error(c.preset ? `the oidc connection's preset "${c.preset}" is not google, microsoft or apple` : "the oidc connection has neither issuer nor preset");
}

// A connection that cannot work is the app's mistake: a plain Error (an unexpected 500), never a business code.
export function providerOf(ctx: Ctx): Provider {
  const c = ctx.connections?.oidc;
  if (!c?.clientId) throw new Error("the oidc connection has no clientId field");
  const apple = [c.teamId, c.keyId, c.privateKey].filter(Boolean).length;
  if (apple && apple < 3) throw new Error("the oidc connection needs teamId, keyId and privateKey together (Apple's client secret)");
  return { ...c, clientId: c.clientId, issuer: c.issuer || presetIssuer(c) };
}

// An absolute URL: https, or an app's own scheme (com.example.app:/callback) for a native client.
export function isUrl(s: unknown) {
  try {
    return Boolean(new URL(String(s)).protocol);
  } catch {
    return false;
  }
}

// A GET of public JSON (discovery, JWKS): reading twice is harmless, so no answer means upstream_unavailable.
async function getJson(url: string, what: string): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e: any) {
    throw fail("upstream_unavailable", `${what} did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  if (res.status === 429) throw fail("rate_limited", `${what} answered 429 (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 500) throw fail("upstream_unavailable", `${what} answered HTTP ${res.status}`);
  const text = await res.text();
  if (!res.ok) throw new Error(`${what} answered HTTP ${res.status} at ${url}: check the oidc connection`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${what} at ${url} is not JSON: check the oidc connection`);
  }
}

const cache = new Map<string, { at: number; value: any }>();
async function cachedJson(url: string, what: string, fresh = false) {
  const hit = cache.get(url);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = await getJson(url, what);
  cache.set(url, { at: Date.now(), value });
  return value;
}

type Need = "authorization_endpoint" | "token_endpoint" | "jwks_uri";
const GIVEN: Record<Need, keyof Conn> = {
  authorization_endpoint: "authorizationEndpoint",
  token_endpoint: "tokenEndpoint",
  jwks_uri: "jwksUri",
};

// The endpoints the connection names, else the issuer's discovery document (OpenID Connect Discovery 1.0).
export async function endpointsOf(p: Provider, need: Need[]): Promise<Endpoints> {
  const given: Endpoints = { issuer: p.issuer };
  for (const n of need) if (p[GIVEN[n]]) given[n] = String(p[GIVEN[n]]);
  if (need.every((n) => given[n])) return given;
  const url = `${p.issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`;
  const doc = await cachedJson(url, "the issuer's discovery document");
  if (typeof doc?.issuer !== "string" || (!doc.issuer.includes("{tenantid}") && doc.issuer.replace(/\/+$/, "") !== p.issuer.replace(/\/+$/, "")))
    throw new Error(`the discovery document at ${url} names issuer ${JSON.stringify(doc?.issuer)}, not ${p.issuer}`);
  const out: Endpoints = { issuer: doc.issuer };
  for (const n of need) {
    const v = given[n] ?? doc[n];
    if (typeof v !== "string") throw new Error(`the discovery document at ${url} has no ${n}`);
    out[n] = v;
  }
  return out;
}

const signingKeys = (doc: any) => (Array.isArray(doc?.keys) ? doc.keys : []).filter((k: any) => !k.use || k.use === "sig");
function pickKey(keys: any[], header: any) {
  if (header.kid) return keys.find((k) => k.kid === header.kid);
  const fit = keys.filter((k) => k.kty === ALGS[header.alg]?.kty);
  return fit.length === 1 ? fit[0] : undefined;
}

export const loadJwks = (uri: string) => cachedJson(uri, "the issuer's JWKS");

// The id_token's signature (a key of the issuer's JWKS; an unknown kid reloads it once, for a rotated key), then its
// claims: iss, aud (and azp), exp, nonce when the caller sent one.
export async function checkIdToken(p: Provider, ends: Endpoints, idToken: string, nonce?: string) {
  const jws = decodeJws(idToken);
  if (!jws) throw fail("invalid_signature", "the id_token is not a compact JWS");
  if (!ALGS[jws.header.alg]) throw fail("invalid_signature", `the id_token's alg ${JSON.stringify(jws.header.alg)} is not RS256 or ES256`);
  let key = pickKey(signingKeys(await loadJwks(ends.jwks_uri!)), jws.header);
  if (!key) key = pickKey(signingKeys(await cachedJson(ends.jwks_uri!, "the issuer's JWKS", true)), jws.header);
  if (!key) throw fail("invalid_signature", `no key ${JSON.stringify(jws.header.kid ?? null)} in the issuer's JWKS`);
  if (!verifyJws(jws, key)) throw fail("invalid_signature", "the id_token's signature does not match the issuer's key");

  const c = jws.payload;
  const wantIss = ends.issuer.replace("{tenantid}", String(c.tid ?? "{tenantid}"));
  const google = wantIss === "https://accounts.google.com" && c.iss === "accounts.google.com";
  if (c.iss !== wantIss && !google) throw fail("provider_rejected", `the id_token's iss ${JSON.stringify(c.iss)} is not ${wantIss}`);
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(p.clientId)) throw fail("provider_rejected", `the id_token's aud does not include the clientId`);
  if (c.azp !== undefined && c.azp !== p.clientId) throw fail("provider_rejected", "the id_token's azp is not the clientId");
  if (typeof c.exp !== "number" || c.exp + SKEW_S < Date.now() / 1000) throw fail("provider_rejected", "the id_token has expired");
  if (nonce !== undefined && c.nonce !== nonce) throw fail("provider_rejected", "the id_token's nonce is not the one sent");
  if (typeof c.sub !== "string" || !c.sub) throw fail("provider_rejected", "the id_token has no sub");
  return c;
}

// Apple takes no static secret: an ES256 JWT signed with the team's .p8 key, made fresh for each call.
function clientSecretOf(p: Provider): string | undefined {
  if (!p.teamId) return p.clientSecret;
  let key;
  try {
    key = privateKeyOf(p.privateKey!);
  } catch {
    throw new Error("the oidc connection's privateKey is not a PKCS#8 key (the .p8 file's text)");
  }
  const now = Math.floor(Date.now() / 1000);
  return signEs256({ kid: p.keyId }, { iss: p.teamId, iat: now, exp: now + 300, aud: p.issuer, sub: p.clientId }, key);
}

// RFC 6749 section 5.2 error codes, in the common codes of STANDARD.md.
const OAUTH_ERRORS: Record<string, string> = {
  invalid_grant: "provider_rejected",
  invalid_client: "unauthorized",
  unauthorized_client: "forbidden",
  access_denied: "forbidden",
  invalid_request: "invalid_input",
  invalid_scope: "invalid_input",
  unsupported_grant_type: "invalid_input",
};

// A token endpoint POST (client_secret_post). A code or a rotating refresh token works once: an answer lost on the
// way may have used it, so no answer in time is `timeout`, never retried.
export async function tokenRequest(p: Provider, endpoint: string, params: Record<string, string | undefined>) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...params, client_id: p.clientId, client_secret: clientSecretOf(p) })) if (v) body.set(k, v);
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", "the token endpoint did not answer in time; the grant may have been used");
    throw fail("upstream_unavailable", `the token endpoint did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.ok && typeof json?.access_token === "string") return json;
  if (res.status === 429) throw fail("rate_limited", `the token endpoint answered 429 (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 500) throw fail("upstream_unavailable", `the token endpoint answered HTTP ${res.status}`);
  const err = typeof json?.error === "string" ? json.error : "";
  const said = [err, json?.error_description].filter(Boolean).join(": ") || `HTTP ${res.status}`;
  const code = OAUTH_ERRORS[err] ?? (res.status === 401 ? "unauthorized" : res.status === 403 ? "forbidden" : res.ok ? "provider_rejected" : "invalid_input");
  throw fail(code, said);
}

export function tokensOf(json: any, keepRefresh?: string): Tokens {
  const t: Tokens = { accessToken: json.access_token };
  const refresh = typeof json.refresh_token === "string" ? json.refresh_token : keepRefresh;
  if (refresh) t.refreshToken = refresh;
  if (typeof json.id_token === "string") t.idToken = json.id_token;
  const exp = Number(json.expires_in);
  if (Number.isInteger(exp)) t.expiresIn = exp;
  return t;
}
