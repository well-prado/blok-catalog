// mapbox/geocode@1 (implements geo/geocode@1): an address to coordinates (GET /search/geocode/v6/forward), or
// coordinates to an address (GET /search/geocode/v6/reverse), with the first feature of Mapbox's answer.
// The token travels in the query string (Mapbox's only way): never put the URL or the token in an error.

type Input = { address?: string; lat?: number; lng?: number; language?: string; country?: string };
type Ctx = { connections?: { mapbox?: { accessToken?: string; apiBase?: string } } };
type Components = Partial<Record<
  "streetNumber" | "route" | "neighborhood" | "city" | "state" | "stateCode" | "postalCode" | "country" | "countryCode",
  string
>>;
type Output = { lat: number; lng: number; formatted: string; components: Components };

const TIMEOUT_MS = 10_000;
// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function request(input: Input): { path: string; query: URLSearchParams } {
  const hasAddress = typeof input.address === "string" && input.address.trim() !== "";
  const hasPoint = typeof input.lat === "number" && typeof input.lng === "number";
  if (hasAddress === hasPoint) throw fail("invalid_input", "give either address, or lat and lng");
  const query = new URLSearchParams();
  if (hasAddress) query.set("q", input.address!.trim());
  else {
    query.set("longitude", String(input.lng));
    query.set("latitude", String(input.lat));
  }
  query.set("limit", "1");
  if (input.language) query.set("language", input.language);
  if (input.country && hasAddress) query.set("country", input.country.toLowerCase());
  return { path: `/search/geocode/v6/${hasAddress ? "forward" : "reverse"}`, query };
}

export function components(context: any): Components {
  const c = context ?? {};
  const out: Components = {};
  const put = (field: keyof Components, v: unknown) => {
    if (typeof v === "string" && v && out[field] === undefined) out[field] = v;
  };
  put("streetNumber", c.address?.address_number);
  put("route", c.address?.street_name);
  put("route", c.street?.name);
  put("neighborhood", c.neighborhood?.name);
  put("neighborhood", c.locality?.name);
  put("city", c.place?.name);
  put("state", c.region?.name);
  put("stateCode", c.region?.region_code);
  put("postalCode", c.postcode?.name);
  put("country", c.country?.name);
  put("countryCode", typeof c.country?.country_code === "string" ? c.country.country_code.toUpperCase() : undefined);
  return out;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.mapbox;
  if (!conn?.accessToken) throw new Error("the mapbox connection has no accessToken field");
  const { path, query } = request(input);
  query.set("access_token", conn.accessToken);
  const base = (conn.apiBase ?? "https://api.mapbox.com").replace(/\/+$/, "");

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}${path}?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Mapbox did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `Mapbox could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  const said = typeof body?.message === "string" && body.message ? body.message.split(conn.accessToken).join("***") : `HTTP ${res.status}`;
  if (res.status === 401) throw fail("unauthorized", `Mapbox refused the access token: ${said}`);
  if (res.status === 403) throw fail("forbidden", said);
  if (res.status === 429) {
    const reset = res.headers.get("x-rate-limit-reset");
    const wait = reset ? Math.max(0, Number(reset) - Math.floor(Date.now() / 1000)) : "?";
    throw fail("rate_limited", `${said} (retry after ${wait} s)`);
  }
  if (res.status >= 400 && res.status < 500) throw fail("invalid_input", said);
  if (res.status !== 200 || !Array.isArray(body?.features)) throw fail("upstream_unavailable", `${said} (HTTP ${res.status})`);

  const f = body.features[0];
  if (!f) throw fail("not_found", "Mapbox found no place for this address or point");
  const p = f.properties ?? {};
  const lng = p.coordinates?.longitude ?? f.geometry?.coordinates?.[0];
  const lat = p.coordinates?.latitude ?? f.geometry?.coordinates?.[1];
  if (typeof lat !== "number" || typeof lng !== "number") throw fail("upstream_unavailable", "Mapbox answered a feature without coordinates");
  const formatted = p.full_address ?? [p.name, p.place_formatted].filter(Boolean).join(", ");
  return { lat, lng, formatted: String(formatted), components: components(p.context) };
}
