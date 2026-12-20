// google-maps/geocode@1 (implements geo/geocode@1): an address to coordinates, or coordinates to an address, with the
// Geocoding API. Geocoding answers HTTP 200 with a status field for most failures; each status maps to a common code.
import { base, call, connection, fail, httpFailure, words, type Ctx } from "../lib/client.ts";

type Input = { address?: string; lat?: number; lng?: number; language?: string; region?: string };
type Components = Partial<Record<
  "streetNumber" | "route" | "neighborhood" | "city" | "state" | "stateCode" | "postalCode" | "country" | "countryCode",
  string
>>;
type Output = { lat: number; lng: number; formatted: string; components: Components };

export function query(input: Input): URLSearchParams {
  const hasAddress = typeof input.address === "string" && input.address.trim() !== "";
  const hasPoint = typeof input.lat === "number" && typeof input.lng === "number";
  if (hasAddress === hasPoint) throw fail("invalid_input", "give either address, or lat and lng");
  const q = new URLSearchParams();
  if (hasAddress) q.set("address", input.address!.trim());
  else q.set("latlng", `${input.lat},${input.lng}`);
  if (input.language) q.set("language", input.language);
  if (input.region && hasAddress) q.set("region", input.region.toLowerCase());
  return q;
}

export function components(parts: any[]): Components {
  const out: Components = {};
  const take = (type: string, field: keyof Components, short = false) => {
    const p = parts.find((p) => Array.isArray(p?.types) && p.types.includes(type));
    if (p && out[field] === undefined) out[field] = String(short ? p.short_name : p.long_name);
  };
  take("street_number", "streetNumber");
  take("route", "route");
  for (const t of ["neighborhood", "sublocality_level_1", "sublocality"]) take(t, "neighborhood");
  for (const t of ["locality", "postal_town", "administrative_area_level_2"]) take(t, "city");
  take("administrative_area_level_1", "state");
  take("administrative_area_level_1", "stateCode", true);
  take("postal_code", "postalCode");
  take("country", "country");
  take("country", "countryCode", true);
  return out;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = connection(ctx);
  const q = query(input);
  q.set("key", conn.apiKey);
  const a = await call(`${base(conn, "https://maps.googleapis.com")}/maps/api/geocode/json?${q}`, { method: "GET" });
  if (a.status !== 200 || typeof a.body?.status !== "string") throw httpFailure(a, conn.apiKey);

  const said = words(a.body.error_message, conn.apiKey, a.body.status);
  switch (a.body.status) {
    case "OK":
      break;
    case "ZERO_RESULTS":
      throw fail("not_found", "Google found no place for this address or point");
    case "OVER_DAILY_LIMIT":
      throw fail("quota_exceeded", `Google's daily limit or billing refused the request: ${said}`);
    case "OVER_QUERY_LIMIT":
      throw fail("rate_limited", `${said} (retry after a few seconds)`);
    case "REQUEST_DENIED":
      throw /api key/i.test(said) && /invalid|missing|expired/i.test(said)
        ? fail("unauthorized", `Google refused the API key: ${said}`)
        : fail("forbidden", said);
    case "INVALID_REQUEST":
      throw fail("invalid_input", said);
    default:
      throw fail("upstream_unavailable", `Google Maps answered ${said}`);
  }
  const first = a.body.results?.[0];
  const loc = first?.geometry?.location;
  if (typeof loc?.lat !== "number" || typeof loc?.lng !== "number") throw fail("upstream_unavailable", "Google Maps answered OK without a location");
  return { lat: loc.lat, lng: loc.lng, formatted: String(first.formatted_address ?? ""), components: components(first.address_components ?? []) };
}
