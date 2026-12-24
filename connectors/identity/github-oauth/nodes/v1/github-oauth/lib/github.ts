// What the github-oauth nodes share: the connection, PKCE S256 and the errors.
import { createHash, randomBytes } from "node:crypto";

export type Conn = { clientId?: string; clientSecret?: string; apiBase?: string; webBase?: string };
export type Ctx = { connections?: { "github-oauth"?: Conn } };

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function connOf(ctx: Ctx, needSecret: boolean) {
  const c = ctx.connections?.["github-oauth"];
  if (!c?.clientId) throw new Error("the github-oauth connection has no clientId field");
  if (needSecret && !c.clientSecret) throw new Error("the github-oauth connection has no clientSecret field");
  return {
    clientId: c.clientId,
    clientSecret: c.clientSecret ?? "",
    apiBase: (c.apiBase || "https://api.github.com").replace(/\/+$/, ""),
    webBase: (c.webBase || "https://github.com").replace(/\/+$/, ""),
  };
}

export const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
export function pkce(verifier?: string) {
  const codeVerifier = verifier ?? randomBytes(32).toString("base64url");
  return { codeVerifier, codeChallenge: createHash("sha256").update(codeVerifier).digest("base64url") };
}

export function isUrl(s: unknown) {
  try {
    return Boolean(new URL(String(s)).protocol);
  } catch {
    return false;
  }
}
