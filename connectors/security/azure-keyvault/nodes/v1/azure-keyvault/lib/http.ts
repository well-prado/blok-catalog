// The one place the azure-keyvault nodes talk HTTP. Every failure becomes one of the catalog's common error codes, and no
// message ever carries a credential, a request header or the URL (the URL may hold a key in its query).

export type Answer = { status: number; body: any; headers: Headers };

export const TIMEOUT_MS = 15_000;
export const SERVICE = "Azure Key Vault";

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export async function send(url: string, init: RequestInit): Promise<Answer> {
  let res: Response;
  try {
    // A redirect is never followed: it could carry a credential in the query or header to another host.
    res = await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `${SERVICE} did not answer within ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `${SERVICE} could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
  }
  let text: string;
  try {
    text = await res.text();
  } catch {
    throw fail("upstream_unavailable", `${SERVICE}'s answer was cut (HTTP ${res.status})`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
}

// A refused request, by HTTP status, as one of the codes the node declares (`declared`); a 4xx whose usual code the node
// does not declare is provider_rejected. `said` is the service's own words about it.
export function refuse(a: Answer, said: string, declared: readonly string[], byStatus: Record<number, string> = {}): never {
  const s = a.status;
  let code = byStatus[s];
  if (!code) {
    if (s === 429) {
      throw fail("rate_limited", `${SERVICE}: ${said} (retry after ${a.headers.get("retry-after") ?? "?"} s)`);
    }
    if (s >= 500) throw fail("upstream_unavailable", `${SERVICE} failed: ${said} (HTTP ${s})`);
    code = { 400: "invalid_input", 422: "invalid_input", 401: "unauthorized", 402: "quota_exceeded", 403: "forbidden", 404: "not_found", 409: "conflict" }[s] ?? "provider_rejected";
  }
  if (!declared.includes(code)) code = "provider_rejected";
  throw fail(code, `${SERVICE}: ${said} (HTTP ${s})`);
}
