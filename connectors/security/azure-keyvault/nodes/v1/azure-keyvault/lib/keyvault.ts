// Azure Key Vault's data plane (api-version 7.4) for the azure-keyvault nodes. The access token comes from Microsoft
// Entra ID by client credentials (POST {authBase}/{tenantId}/oauth2/v2.0/token, scope https://vault.azure.net/.default)
// and is kept in memory until a minute before it expires, keyed by the whole credential, so concurrent steps of one
// worker share it safely. A vault 401 drops it and asks once more. No secret, token or URL ever goes into an error.
import { createHash } from "node:crypto";
import { type Answer, fail, refuse, send } from "./http.ts";

export { fail };
export type Conn = { tenantId?: string; clientId?: string; clientSecret?: string; vaultUrl?: string; authBase?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { keyvault?: Conn } };

export const API_VERSION = "7.4";
export const NAME = /^[0-9A-Za-z-]{1,127}$/; // a secret or key name
export const VERSION = /^[0-9A-Za-z]{1,64}$/; // a secret or key version (32 hex characters in Azure)
export const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "provider_rejected", "rate_limited", "upstream_unavailable", "timeout"] as const;

type Ready = { tenantId: string; clientId: string; clientSecret: string; vault: string; auth: string };
const tokens = new Map<string, { token: string; until: number }>();

export function connection(ctx: Ctx): Ready {
  const c = ctx.connections?.keyvault;
  for (const f of ["tenantId", "clientId", "clientSecret", "vaultUrl"] as const)
    if (!c?.[f]) throw new Error(`the keyvault connection has no ${f} field`);
  if (!/^[0-9A-Za-z.-]+$/.test(c!.tenantId!)) throw new Error("the keyvault connection's tenantId must be a tenant id or domain");
  return {
    tenantId: c!.tenantId!,
    clientId: c!.clientId!,
    clientSecret: c!.clientSecret!,
    vault: (c!.apiBase ?? c!.vaultUrl!).replace(/\/+$/, ""),
    auth: (c!.authBase ?? "https://login.microsoftonline.com").replace(/\/+$/, ""),
  };
}

const cacheKey = (r: Ready) => createHash("sha256").update([r.auth, r.tenantId, r.clientId, r.clientSecret].join("\n")).digest("hex");

async function token(r: Ready): Promise<string> {
  const key = cacheKey(r);
  const hit = tokens.get(key);
  if (hit && hit.until > Date.now()) return hit.token;
  const a = await send(`${r.auth}/${r.tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: r.clientId, client_secret: r.clientSecret, scope: "https://vault.azure.net/.default" }).toString(),
  });
  if (a.status === 200 && typeof a.body?.access_token === "string") {
    const life = Number(a.body.expires_in ?? 3599) * 1000;
    tokens.set(key, { token: a.body.access_token, until: Date.now() + Math.max(0, life - 60_000) });
    return a.body.access_token;
  }
  // Entra ID's words: error (invalid_client, unauthorized_client, ...) and the first line of error_description.
  const why = [a.body?.error, String(a.body?.error_description ?? "").split(/\r?\n/)[0]].filter(Boolean).join(": ") || `HTTP ${a.status}`;
  if (a.status === 429 || a.status >= 500) refuse(a, `the token endpoint: ${why}`, ERRORS);
  throw fail("unauthorized", `Microsoft Entra ID refused the keyvault connection's client credentials: ${why} (HTTP ${a.status})`);
}

const said = (a: Answer) => {
  const e = a.body?.error;
  if (!e || typeof e !== "object") return `HTTP ${a.status}`;
  return [e.code, e.innererror?.code, e.message].filter((s) => typeof s === "string" && s).join(": ");
};

// One call to the vault: GET or POST {vault}{path}?api-version=7.4 with the Bearer token.
export async function vault(ctx: Ctx, method: "GET" | "POST", path: string, body?: unknown): Promise<any> {
  const r = connection(ctx);
  for (let attempt = 1; ; attempt++) {
    const t = await token(r);
    const a = await send(`${r.vault}${path}?api-version=${API_VERSION}`, {
      method,
      headers: { authorization: `Bearer ${t}`, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (a.status === 200) return a.body;
    if (a.status === 401 && attempt === 1) {
      tokens.delete(cacheKey(r)); // revoked or expired early: one fresh token
      continue;
    }
    refuse(a, said(a), ERRORS);
  }
}

// Key Vault speaks base64url; the catalog's binary fields are standard base64.
export const toUrl = (b64: string) => b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const fromUrl = (u: string) => {
  const s = u.replace(/-/g, "+").replace(/_/g, "/");
  return s + "=".repeat((4 - (s.length % 4)) % 4);
};
export const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
export const ALGORITHMS = ["RSA-OAEP-256", "RSA-OAEP", "RSA1_5"] as const;

// "https://v.vault.azure.net/keys/name/0123..." → "0123..."
export const versionOf = (kid: unknown) => (typeof kid === "string" ? (kid.split("/").pop() ?? null) : null);

export function checkKey(input: { key: string; version?: string; algorithm?: string }) {
  if (!NAME.test(input.key)) throw fail("invalid_input", `"${input.key}" is not a Key Vault key name`);
  if (input.version !== undefined && !VERSION.test(input.version)) throw fail("invalid_input", `"${input.version}" is not a key version`);
  if (input.algorithm !== undefined && !(ALGORITHMS as readonly string[]).includes(input.algorithm))
    throw fail("invalid_input", `algorithm must be one of ${ALGORITHMS.join(", ")}`);
  return `/keys/${input.key}${input.version ? `/${input.version}` : ""}`;
}

// For tests: forget every cached token.
export const forgetTokens = () => tokens.clear();
