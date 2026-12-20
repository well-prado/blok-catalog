// google-maps/distance@1: a distance matrix with the Routes API's computeRouteMatrix (the successor of the legacy
// Distance Matrix API). The key goes in X-Goog-Api-Key, never the URL; the field mask asks only for what we answer.
import { base, call, connection, fail, httpFailure, words, type Ctx } from "../lib/client.ts";

type Place = { address?: string; lat?: number; lng?: number };
type Input = {
  origins: Place[];
  destinations: Place[];
  travelMode?: "DRIVE" | "WALK" | "BICYCLE" | "TWO_WHEELER" | "TRANSIT";
  trafficAware?: boolean;
  language?: string;
};
type Element = {
  origin: number;
  destination: number;
  status: "ok" | "no_route" | "error";
  distanceMeters?: number;
  durationSeconds?: number;
  message?: string;
};

export const FIELD_MASK = "originIndex,destinationIndex,status,condition,distanceMeters,duration";
const MAX_SIDE = 25;

function waypoint(p: Place, where: string) {
  const hasAddress = typeof p?.address === "string" && p.address.trim() !== "";
  const hasPoint = typeof p?.lat === "number" && typeof p?.lng === "number";
  if (hasAddress === hasPoint) throw fail("invalid_input", `${where}: give either address, or lat and lng`);
  return {
    waypoint: hasAddress ? { address: p.address!.trim() } : { location: { latLng: { latitude: p.lat, longitude: p.lng } } },
  };
}

export function body(input: Input) {
  const mode = input.travelMode ?? "DRIVE";
  for (const side of ["origins", "destinations"] as const) {
    const list = input[side];
    if (!Array.isArray(list) || list.length < 1 || list.length > MAX_SIDE)
      throw fail("invalid_input", `${side}: give 1 to ${MAX_SIDE} places`);
  }
  if (mode === "TRANSIT" && input.origins.length * input.destinations.length > 100)
    throw fail("invalid_input", "TRANSIT takes at most 100 origin-destination pairs");
  if (input.trafficAware && mode !== "DRIVE" && mode !== "TWO_WHEELER")
    throw fail("invalid_input", "trafficAware is only for DRIVE and TWO_WHEELER");
  const out: Record<string, unknown> = {
    origins: input.origins.map((p, i) => waypoint(p, `origins[${i}]`)),
    destinations: input.destinations.map((p, i) => waypoint(p, `destinations[${i}]`)),
    travelMode: mode,
  };
  if (mode === "DRIVE" || mode === "TWO_WHEELER") out.routingPreference = input.trafficAware ? "TRAFFIC_AWARE" : "TRAFFIC_UNAWARE";
  if (input.language) out.languageCode = input.language;
  return out;
}

// Routes answers a duration as "123s" (a protobuf Duration); a whole number of seconds is enough for travel.
const seconds = (d: unknown) => {
  const m = /^(\d+(?:\.\d+)?)s$/.exec(String(d ?? ""));
  return m ? Math.round(Number(m[1])) : undefined;
};

export function element(e: any, key: string): Element {
  // proto3 JSON leaves out zero: an absent index is 0.
  const out: Element = { origin: Number(e?.originIndex ?? 0), destination: Number(e?.destinationIndex ?? 0), status: "ok" };
  if (e?.status?.code) return { ...out, status: "error", message: words(e.status.message, key, `code ${e.status.code}`) };
  if (e?.condition !== "ROUTE_EXISTS") return { ...out, status: "no_route" };
  out.distanceMeters = Number.isInteger(e.distanceMeters) ? e.distanceMeters : 0; // same place: 0 m, left out by proto3
  out.durationSeconds = seconds(e.duration) ?? 0;
  return out;
}

export default async function execute(input: Input, ctx: Ctx): Promise<{ elements: Element[] }> {
  const conn = connection(ctx);
  const payload = body(input);
  const a = await call(`${base(conn, "https://routes.googleapis.com")}/distanceMatrix/v2:computeRouteMatrix`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": conn.apiKey, "x-goog-fieldmask": FIELD_MASK },
    body: JSON.stringify(payload),
  });
  if (a.status !== 200) throw httpFailure(a, conn.apiKey);
  if (!Array.isArray(a.body)) throw fail("upstream_unavailable", "Google Maps answered without a route matrix");
  const elements = a.body.map((e: any) => element(e, conn.apiKey));
  elements.sort((x, y) => x.origin - y.origin || x.destination - y.destination);
  return { elements };
}
