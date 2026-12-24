// openexchangerates/rates@1: the latest rates from GET /api/latest.json. The App ID travels in the Authorization header
// ("Token <app id>", which Open Exchange Rates takes as well as ?app_id=), so it is never in a URL or a log of one.
// Each rate is read from the answer's own text, not from JSON.parse: the decimal Open Exchange Rates wrote is passed on
// digit for digit, never through a binary float (0.1 + 0.2 is not 0.3, and money must not drift).

type Input = { base?: string; symbols?: string[] };
type Ctx = { connections?: { openexchangerates?: { appId?: string; apiBase?: string } } };
type Output = { base: string; timestamp: number; date: string; rates: { currency: string; rate: string }[]; rate?: string };

const TIMEOUT_MS = 10_000;
const CODE = /^[A-Za-z]{3}$/;
// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// A JSON number as a plain decimal string: "1.6e-5" is "0.000016", "5.40" stays "5.40".
export function plain(token: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(token);
  if (!m) throw fail("upstream_unavailable", `Open Exchange Rates answered a rate that is not a number: ${token.slice(0, 20)}`);
  const [, sign, int, frac = "", exp] = m;
  if (!exp) return `${sign}${int!.replace(/^0+(?=\d)/, "")}${frac ? `.${frac}` : ""}`;
  const digits = int! + frac;
  const point = int!.length + Number(exp);
  let out: string;
  if (point <= 0) out = `0.${"0".repeat(-point)}${digits}`;
  else if (point >= digits.length) out = digits + "0".repeat(point - digits.length);
  else out = `${digits.slice(0, point)}.${digits.slice(point)}`;
  out = out.replace(/^0+(?=\d)/, "");
  if (out.includes(".")) out = out.replace(/0+$/, "").replace(/\.$/, "");
  return sign + out;
}

// The "rates" object of the answer's text, each value as written.
export function rawRates(text: string): { currency: string; rate: string }[] {
  const block = /"rates"\s*:\s*\{([^}]*)\}/.exec(text);
  if (!block) throw fail("upstream_unavailable", "Open Exchange Rates answered without rates");
  const out: { currency: string; rate: string }[] = [];
  for (const [, currency, num] of block[1]!.matchAll(/"([A-Za-z0-9]+)"\s*:\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g))
    out.push({ currency: currency!, rate: plain(num!) });
  return out.sort((a, b) => (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0));
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.openexchangerates;
  if (!conn?.appId) throw new Error("the openexchangerates connection has no appId field");
  const base = (input.base ?? "USD").toUpperCase();
  const symbols = (input.symbols ?? []).map((s) => String(s).toUpperCase());
  if (!CODE.test(base) || symbols.some((s) => !CODE.test(s))) throw fail("invalid_input", "base and symbols must be 3-letter currency codes");
  const q = new URLSearchParams();
  if (base !== "USD") q.set("base", base);
  if (symbols.length) q.set("symbols", [...new Set(symbols)].join(","));
  const url = `${(conn.apiBase ?? "https://openexchangerates.org").replace(/\/+$/, "")}/api/latest.json${q.size ? `?${q}` : ""}`;

  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { headers: { authorization: `Token ${conn.appId}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Open Exchange Rates did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `Open Exchange Rates could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}

  if (res.status === 200 && body && !body.error && typeof body.timestamp === "number") {
    const rates = rawRates(text);
    const missing = symbols.filter((s) => !rates.some((r) => r.currency === s));
    if (missing.length) throw fail("invalid_input", `Open Exchange Rates has no rate for ${missing.join(", ")}`);
    const out: Output = { base: String(body.base ?? base), timestamp: body.timestamp, date: new Date(body.timestamp * 1000).toISOString(), rates };
    if (symbols.length === 1) out.rate = rates.find((r) => r.currency === symbols[0])!.rate;
    return out;
  }
  const what = typeof body?.message === "string" ? body.message : "";
  const said = ([what, body?.description].filter((s) => typeof s === "string" && s).join(": ") || `HTTP ${res.status}`).split(conn.appId).join("***");
  if (what === "missing_app_id" || what === "invalid_app_id" || res.status === 401) throw fail("unauthorized", `Open Exchange Rates refused the App ID: ${said}`);
  if (what === "not_allowed") throw fail("forbidden", said); // a feature the plan lacks, such as another base
  if (what === "access_restricted") throw fail("quota_exceeded", said); // the plan's requests are used up, or the account is suspended
  if (what === "invalid_base" || res.status === 400) throw fail("invalid_input", said);
  if (res.status === 403) throw fail("forbidden", said);
  if (res.status === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 400 && res.status < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said} (HTTP ${res.status})`);
}
