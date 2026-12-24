// The one place the auth0 nodes talk to Auth0's Management API v2 (https://{domain}/api/v2): `auth0(ctx)` reads the
// connection (domain, clientId, clientSecret; apiBase optional), gets a Management API token with the client-credentials
// grant (POST /oauth/token, audience https://{domain}/api/v2/), keeps it until a minute before it expires, and answers
// `call(method, path, body?)` with the JSON body, or throws one of the contracts' common error codes. A 401 from the API
// (a revoked token) drops the cached token and tries once more. Never put the secret or a token in an error message.
import { createHash } from "node:crypto";

export type Conn = { domain?: string; clientId?: string; clientSecret?: string; apiBase?: string };
export type Ctx = { connections?: { auth0?: Conn } };

const TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function codeFor(status: number) {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

async function send(url: string, init: RequestInit): Promise<{ status: number; body: any }> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Auth0 did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `Auth0 did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, body };
}

// Auth0's {statusCode, error, message, errorCode} (the API) or {error, error_description} (/oauth/token).
function refusal(status: number, body: any): Error {
  const said = [body?.errorCode ?? body?.error, body?.message ?? body?.error_description].filter((s) => typeof s === "string" && s).join(": ");
  return fail(status < 400 ? "upstream_unavailable" : codeFor(status), said || `HTTP ${status}`);
}

const tokens = new Map<string, { token: string; until: number }>();

export function forgetTokens() {
  tokens.clear();
}

export function domainOf(domain: string): string {
  return domain.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

export function auth0(ctx: Ctx) {
  const conn = ctx.connections?.auth0;
  for (const f of ["domain", "clientId", "clientSecret"] as const)
    if (!conn?.[f]) throw fail("unauthorized", `the auth0 connection has no ${f} field`);
  const domain = domainOf(conn!.domain!);
  const base = (conn!.apiBase ?? `https://${domain}`).replace(/\/+$/, "");
  const { clientId, clientSecret } = conn as Required<Conn>;
  const key = `${base}|${clientId}|${createHash("sha256").update(clientSecret).digest("hex").slice(0, 16)}`;

  async function token(): Promise<string> {
    const hit = tokens.get(key);
    if (hit && hit.until > Date.now()) return hit.token;
    const { status, body } = await send(`${base}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret, audience: `https://${domain}/api/v2/` }),
    });
    if (status !== 200 || typeof body?.access_token !== "string") throw refusal(status === 200 ? 502 : status, body);
    const life = typeof body.expires_in === "number" ? body.expires_in : 86400;
    tokens.set(key, { token: body.access_token, until: Date.now() + Math.max(0, life - 60) * 1000 });
    return body.access_token;
  }

  return async function call(method: string, path: string, payload?: unknown): Promise<any> {
    for (let attempt = 1; ; attempt++) {
      const { status, body } = await send(`${base}/api/v2${path}`, {
        method,
        headers: { authorization: `Bearer ${await token()}`, "content-type": "application/json", accept: "application/json" },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
      if (status === 401 && attempt === 1) {
        tokens.delete(key);
        continue;
      }
      if (status >= 200 && status < 300 && body && typeof body === "object") return body;
      throw refusal(status >= 200 && status < 300 ? 502 : status, body);
    }
  };
}

export function userPath(userId: string): string {
  const id = String(userId ?? "").trim();
  if (!id) throw fail("invalid_input", "userId must be an Auth0 user id (auth0|..., google-oauth2|...)");
  return `/users/${encodeURIComponent(id)}`;
}
