// ipinfo/lookup@1: where an IP address is, from IPinfo's GET /{ip}. The token travels only in the Authorization header.
import { isIP } from "node:net";

type Ctx = { connections?: { ipinfo?: { token?: string; apiBase?: string } } };
type Output = {
  ip: string;
  bogon: boolean;
  hostname?: string;
  city?: string;
  region?: string;
  country?: string;
  postal?: string;
  loc?: string;
  lat?: number;
  lng?: number;
  org?: string;
  timezone?: string;
};

const TIMEOUT_MS = 10_000;
const FIELDS = ["hostname", "city", "region", "country", "postal", "loc", "org", "timezone"] as const;
// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function answer(body: any): Output {
  const out: Output = { ip: String(body.ip), bogon: body.bogon === true };
  for (const k of FIELDS) if (typeof body[k] === "string" && body[k]) out[k] = body[k];
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(out.loc ?? "");
  if (m) {
    out.lat = Number(m[1]);
    out.lng = Number(m[2]);
  }
  return out;
}

export default async function execute(input: { ip: string }, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.ipinfo;
  if (!conn?.token) throw new Error("the ipinfo connection has no token field");
  const ip = String(input.ip ?? "").trim();
  if (!isIP(ip)) throw fail("invalid_input", "ip is not an IPv4 or IPv6 address");
  const base = (conn.apiBase ?? "https://ipinfo.io").replace(/\/+$/, "");

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/${encodeURIComponent(ip)}`, {
      headers: { authorization: `Bearer ${conn.token}`, accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `IPinfo did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `IPinfo could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200 && typeof body?.ip === "string") return answer(body);

  const err = body?.error ?? {};
  const said = ([err.title, err.message].filter((s) => typeof s === "string" && s).join(": ") || `HTTP ${res.status}`)
    .split(conn.token)
    .join("***");
  if (res.status === 401 || (res.status === 403 && /token/i.test(said))) throw fail("unauthorized", `IPinfo refused the token: ${said}`);
  if (res.status === 403) throw fail("forbidden", said);
  if (res.status === 429) {
    if (/month|plan|quota|upgrade/i.test(said)) throw fail("quota_exceeded", said);
    throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  }
  if (res.status >= 400 && res.status < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said} (HTTP ${res.status})`);
}
