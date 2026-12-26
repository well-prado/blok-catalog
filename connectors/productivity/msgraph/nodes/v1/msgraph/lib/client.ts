// The msgraph nodes' one way to Microsoft Graph: a bearer token (the connection's accessToken, or one minted with the
// client credentials grant and kept until a minute before it expires), a timeout, and Graph's error answers mapped to
// the catalog's common codes. No message carries a token or the client secret.
import { createHash } from "node:crypto";

export type GraphConn = {
  accessToken?: string;
  tenantId?: string;
  clientId?: string;
  clientSecret?: string;
  apiBase?: string;
  authBase?: string;
};
export type GraphCtx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { msgraph?: GraphConn };
};

// Tests lower the timeout; nothing else changes it.
export const limits = { timeoutMs: 15_000 };
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);
const QUOTA = new Set(["ErrorQuotaExceeded", "ErrorExceededMessageLimit", "ErrorSubmissionQuotaExceeded"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// Minted tokens, by tenant, client, secret (hashed) and authBase. Safe to share between concurrent requests.
const minted = new Map<string, { token: string; until: number }>();
export const forgetTokens = () => minted.clear();

// The connection's fields, checked: a configuration error (no code) when it can give no token.
export function conn(ctx: GraphCtx): GraphConn & { appOnly: boolean } {
  const c = ctx.connections?.msgraph;
  if (c?.accessToken) return { ...c, appOnly: false };
  if (c?.tenantId && c.clientId && c.clientSecret) return { ...c, appOnly: true };
  throw new Error("the msgraph connection needs accessToken, or tenantId, clientId and clientSecret");
}

async function call(url: string, init: RequestInit, what: string, maybe: string) {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(limits.timeoutMs) });
    const bytes = new Uint8Array(await res.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {}
    return { res, body, bytes };
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `${what} did not answer in ${limits.timeoutMs / 1000} s${maybe}`);
    if (NEVER_LEFT.has(e?.code)) throw fail("upstream_unavailable", `${what} could not be reached (${e.code}); nothing was sent`);
    throw fail("upstream_unavailable", `${what} did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
}

const hide = (text: string, secrets: (string | undefined)[]) =>
  secrets.reduce<string>((t, s) => (s ? t.replaceAll(s, "***") : t), text);

async function bearer(c: GraphConn): Promise<string> {
  if (c.accessToken) return c.accessToken;
  const authBase = (c.authBase ?? "https://login.microsoftonline.com").replace(/\/+$/, "");
  const key = [c.tenantId, c.clientId, createHash("sha256").update(c.clientSecret!).digest("hex"), authBase].join("|");
  const kept = minted.get(key);
  if (kept && kept.until > Date.now()) return kept.token;
  const { res, body } = await call(
    `${authBase}/${encodeURIComponent(c.tenantId!)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: c.clientId!,
        client_secret: c.clientSecret!,
        scope: "https://graph.microsoft.com/.default",
      }).toString(),
    },
    "Microsoft identity platform",
    "",
  );
  if (res.ok && typeof body?.access_token === "string") {
    minted.set(key, { token: body.access_token, until: Date.now() + (Number(body.expires_in ?? 3599) - 60) * 1000 });
    return body.access_token;
  }
  const said = hide(String(body?.error_description ?? body?.error ?? `HTTP ${res.status}`).split("\r\n")[0]!, [c.clientSecret]);
  if (res.status === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 500) throw fail("upstream_unavailable", `the token endpoint answered HTTP ${res.status}`);
  // invalid_client (a wrong secret), unauthorized_client, a tenant that does not exist: the credentials are wrong.
  throw fail("unauthorized", `no Graph token for these client credentials: ${said}`);
}

// The answer's status, JSON body and headers when 2xx; any other status throws its code. `maybe` ends the message of a
// failure after which the write may still have happened.
export async function graph(
  ctx: GraphCtx,
  method: string,
  path: string,
  send: { body?: unknown; bytes?: Uint8Array<ArrayBuffer>; headers?: Record<string, string>; maybe?: string } = {},
): Promise<{ status: number; body: any; bytes: Uint8Array; headers: Headers }> {
  const c = conn(ctx);
  const token = await bearer(c);
  const base = (c.apiBase ?? "https://graph.microsoft.com").replace(/\/+$/, "");
  const maybe = send.maybe ?? "";
  const { res, body, bytes } = await call(
    `${base}${path}`,
    {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        ...(send.body === undefined ? {} : { "content-type": "application/json" }),
        ...send.headers,
      },
      body: send.bytes ?? (send.body === undefined ? undefined : JSON.stringify(send.body)),
    },
    "Microsoft Graph",
    maybe,
  );
  if (res.ok) return { status: res.status, body, bytes, headers: res.headers };
  if (res.status === 401 && !c.accessToken) minted.clear(); // a minted token Graph no longer takes: mint anew next time

  const code = String(body?.error?.code ?? "");
  const said = hide(`${body?.error?.message ?? `HTTP ${res.status}`}${code ? ` (${code})` : ""}`, [token, c.clientSecret]);
  const s = res.status;
  if (s === 401) throw fail("unauthorized", `${said}: the token expired, was revoked or is for another resource`);
  if (QUOTA.has(code)) throw fail("quota_exceeded", said);
  if (s === 403) throw fail("forbidden", `${said}: the app or user lacks the permission (e.g. Calendars.ReadWrite, Mail.Send)`);
  if (s === 404 || s === 410) throw fail("not_found", said);
  if (s === 409) throw fail("conflict", said);
  if (s === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (s >= 400 && s < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said} (HTTP ${s})${maybe}`);
}

// The mailbox a call acts on: /users/{user}, or /me with a delegated token. An app-only token has no /me.
export function mailbox(ctx: GraphCtx, user: string | undefined): string {
  if (user) return `/v1.0/users/${encodeURIComponent(user)}`;
  if (conn(ctx).appOnly) throw fail("invalid_input", "user is required with client credentials: an app token has no /me");
  return "/v1.0/me";
}

const seg = (s: string) => encodeURIComponent(s);

// Whose files: a drive by id, a SharePoint site's default library, or a user's OneDrive (/me with a delegated token).
export type Where = { user?: string; siteId?: string; driveId?: string };
export function drive(ctx: GraphCtx, where: Where): string {
  if (where.driveId) return `/v1.0/drives/${seg(where.driveId)}`;
  if (where.siteId) return `/v1.0/sites/${seg(where.siteId)}/drive`;
  return `${mailbox(ctx, where.user)}/drive`;
}

// A file or folder by its path from the drive's root; what follows it (/content, /children) goes in `then`.
export function item(ctx: GraphCtx, where: Where, path: string, then = ""): string {
  const clean = path.split("/").filter(Boolean).map(seg).join("/");
  return clean ? `${drive(ctx, where)}/root:/${clean}:${then}` : `${drive(ctx, where)}/root${then}`;
}

// The next page of a list, as the path Graph gave: only one of Graph's own is taken back.
export const nextPage = (body: any): string | null => {
  const link = body?.["@odata.nextLink"];
  if (!link) return null;
  const url = new URL(link);
  return url.pathname + url.search;
};
export function pageOr(cursor: string | undefined, first: string): string {
  if (cursor === undefined) return first;
  if (!cursor.startsWith("/v1.0/")) throw fail("invalid_input", "cursor is not one this node answered");
  return cursor;
}
