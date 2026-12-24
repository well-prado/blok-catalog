// The one place the launchdarkly node talks to LaunchDarkly: the server-side SDK polling endpoint, GET
// {apiBase}/sdk/latest-all with `Authorization: {sdkKey}` (no "Bearer"), answering {flags, segments}. The flags are kept
// 30 s per connection. Errors are the contract's common codes; the SDK key never appears in a message.
import { createHash } from "node:crypto";

export type Conn = { sdkKey?: string; apiBase?: string };
export type Ctx = { connections?: { launchdarkly?: Conn } };

const TIMEOUT_MS = 10_000;
export const CACHE_MS = 30_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

const cache = new Map<string, { flags: Record<string, any>; at: number }>();

export function forgetFlags() {
  cache.clear();
}

export async function flags(ctx: Ctx): Promise<Record<string, any>> {
  const conn = ctx.connections?.launchdarkly;
  if (!conn?.sdkKey) throw fail("unauthorized", "the launchdarkly connection has no sdkKey field");
  const base = (conn.apiBase ?? "https://sdk.launchdarkly.com").replace(/\/+$/, "");
  const key = `${base}|${createHash("sha256").update(conn.sdkKey).digest("hex").slice(0, 16)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.flags;

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/sdk/latest-all`, {
      headers: { authorization: conn.sdkKey, accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `LaunchDarkly did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `LaunchDarkly did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  if (res.status === 401 || res.status === 403 || res.status === 404)
    throw fail("unauthorized", `LaunchDarkly refused the SDK key (HTTP ${res.status}): use the environment's server-side SDK key (sdk-...)`);
  if (res.status === 429) throw fail("rate_limited", "LaunchDarkly: too many requests");
  if (!res.ok || !body?.flags || typeof body.flags !== "object") throw fail("upstream_unavailable", typeof body?.message === "string" ? body.message : `HTTP ${res.status}`);
  cache.set(key, { flags: body.flags, at: Date.now() });
  return body.flags;
}
