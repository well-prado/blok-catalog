// github-oauth/exchange-code@1: trades the code from GitHub's redirect for a user token
// (POST <webBase>/login/oauth/access_token, Accept: application/json), then reads /user and /user/emails and picks
// the primary verified e-mail. GitHub answers a refused code with HTTP 200 and an `error` field.
import { connOf, fail, isUrl, type Ctx } from "../lib/github";

type Input = { code: string; redirectUri: string; codeVerifier?: string };
type Tokens = { accessToken: string; refreshToken?: string; expiresIn?: number };
type Output = {
  subject: string;
  login: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  scopes: string[];
  tokens: Tokens;
};

const TIMEOUT_MS = 10_000;

// GitHub's own error codes for the token exchange.
const GITHUB_ERRORS: Record<string, string> = {
  bad_verification_code: "provider_rejected",
  invalid_grant: "provider_rejected",
  unverified_user_email: "provider_rejected",
  incorrect_client_credentials: "unauthorized",
  redirect_uri_mismatch: "invalid_input",
  invalid_request: "invalid_input",
  application_suspended: "forbidden",
  access_denied: "forbidden",
};

async function exchange(c: ReturnType<typeof connOf>, input: Input) {
  const body = new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, code: input.code, redirect_uri: input.redirectUri });
  if (input.codeVerifier) body.set("code_verifier", input.codeVerifier);
  let res: Response;
  try {
    res = await fetch(`${c.webBase}/login/oauth/access_token`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", "GitHub did not answer in time; the code may have been used");
    throw fail("upstream_unavailable", `GitHub did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let json: any = null;
  try {
    json = JSON.parse(await res.text());
  } catch {}
  if (res.status === 429) throw fail("rate_limited", `GitHub answered 429 (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 500) throw fail("upstream_unavailable", `GitHub answered HTTP ${res.status}`);
  if (res.ok && typeof json?.access_token === "string") return json;
  const err = typeof json?.error === "string" ? json.error : "";
  const said = [err, json?.error_description].filter(Boolean).join(": ") || `HTTP ${res.status}`;
  throw fail(GITHUB_ERRORS[err] ?? (res.status === 401 ? "unauthorized" : res.status === 403 ? "forbidden" : "provider_rejected"), said);
}

// A read with the new token: no answer means nothing changed, so upstream_unavailable.
async function api(c: ReturnType<typeof connOf>, token: string, path: string): Promise<{ status: number; json: any }> {
  let res: Response;
  try {
    res = await fetch(`${c.apiBase}${path}`, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "blok-catalog-github-oauth",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e: any) {
    throw fail("upstream_unavailable", `GitHub's API did not answer ${path} (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let json: any = null;
  try {
    json = JSON.parse(await res.text());
  } catch {}
  if (res.ok) return { status: res.status, json };
  const said = `${path}: ${typeof json?.message === "string" ? json.message : `HTTP ${res.status}`}`;
  if (res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0"))
    throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? res.headers.get("x-ratelimit-reset") ?? "?"})`);
  if (res.status >= 500) throw fail("upstream_unavailable", said);
  return { status: res.status, json };
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const c = connOf(ctx, true);
  if (!input.code) throw fail("invalid_input", "code must not be empty");
  if (!isUrl(input.redirectUri)) throw fail("invalid_input", "redirectUri must be an absolute URL");
  const t = await exchange(c, input);

  const user = await api(c, t.access_token, "/user");
  if (user.status === 401) throw fail("unauthorized", `/user: ${user.json?.message ?? "Bad credentials"}`);
  if (user.status !== 200 || typeof user.json?.id !== "number") throw fail("forbidden", `/user: ${user.json?.message ?? `HTTP ${user.status}`}`);
  // Without the user:email scope (or a GitHub App's email permission) /user/emails answers 403 or 404: the public
  // e-mail of /user, unverified, is all there is.
  const emails = await api(c, t.access_token, "/user/emails");
  const list: any[] = emails.status === 200 && Array.isArray(emails.json) ? emails.json : [];
  const verified = list.find((e) => e?.primary && e?.verified) ?? list.find((e) => e?.verified);

  const tokens: Tokens = { accessToken: t.access_token };
  if (typeof t.refresh_token === "string") tokens.refreshToken = t.refresh_token;
  if (Number.isInteger(t.expires_in)) tokens.expiresIn = t.expires_in;
  const out: Output = {
    subject: String(user.json.id),
    login: String(user.json.login),
    emailVerified: Boolean(verified),
    scopes: typeof t.scope === "string" && t.scope ? t.scope.split(/[ ,]+/) : [],
    tokens,
  };
  const email = verified?.email ?? user.json.email;
  if (typeof email === "string" && email) out.email = email;
  if (typeof user.json.name === "string" && user.json.name) out.name = user.json.name;
  if (typeof user.json.avatar_url === "string" && user.json.avatar_url) out.picture = user.json.avatar_url;
  return out;
}
