// A fake Google Maps Platform (Geocoding API and Routes API computeRouteMatrix) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the googleMaps connection's apiBase and apiKey)
// Geocoding answers HTTP 200 {status, results, error_message?}; Routes answers a JSON array of matrix elements, or
// {error: {code, message, status, details}} as Google APIs do.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-maps-key";
export const PAULISTA = { lat: -23.5613, lng: -46.6565 };

const paulista = {
  formatted_address: "Av. Paulista, 1578 - Bela Vista, São Paulo - SP, 01310-200, Brazil",
  geometry: { location: PAULISTA, location_type: "ROOFTOP" },
  place_id: "ChIJfake-paulista",
  types: ["street_address"],
  address_components: [
    { long_name: "1578", short_name: "1578", types: ["street_number"] },
    { long_name: "Avenida Paulista", short_name: "Av. Paulista", types: ["route"] },
    { long_name: "Bela Vista", short_name: "Bela Vista", types: ["sublocality_level_1", "sublocality", "political"] },
    { long_name: "São Paulo", short_name: "São Paulo", types: ["administrative_area_level_2", "political"] },
    { long_name: "São Paulo", short_name: "SP", types: ["administrative_area_level_1", "political"] },
    { long_name: "Brazil", short_name: "BR", types: ["country", "political"] },
    { long_name: "01310-200", short_name: "01310-200", types: ["postal_code"] },
  ],
};

const geocode = (status: string, results: unknown[] = [], error_message?: string) =>
  Response.json(error_message ? { status, results, error_message } : { status, results });

// Addresses the fake knows: "Av. Paulista ..." finds MASP; "Atlantis" is nowhere; anything else is a made-up place.
function geocodeAnswer(q: URLSearchParams) {
  if (q.get("key") !== FAKE_KEY) return geocode("REQUEST_DENIED", [], "The provided API key is invalid. ");
  const address = q.get("address");
  const latlng = q.get("latlng");
  if (!address && !latlng) return geocode("INVALID_REQUEST", [], "Invalid request. Missing the 'address', 'components', 'latlng' or 'place_id' parameter.");
  if (address && /atlantis/i.test(address)) return geocode("ZERO_RESULTS");
  if (latlng === "0,0") return geocode("ZERO_RESULTS");
  return geocode("OK", [paulista]);
}

const googleError = (code: number, status: string, message: string, reason?: string) =>
  Response.json(
    { error: { code, message, status, details: reason ? [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason, domain: "googleapis.com" }] : [] } },
    { status: code },
  );

// A made-up distance: 1 km and 2 min per index step, "Atlantis" unreachable; index 0 and a 0 m distance left out as
// proto3 JSON does.
function matrix(req: { headers: Headers; body: any }) {
  if (req.headers.get("x-goog-api-key") !== FAKE_KEY) return googleError(400, "INVALID_ARGUMENT", "API key not valid. Please pass a valid API key.", "API_KEY_INVALID");
  if (!req.headers.get("x-goog-fieldmask")) return googleError(400, "INVALID_ARGUMENT", "FieldMask is a required parameter.");
  const { origins, destinations } = req.body ?? {};
  if (!Array.isArray(origins) || !Array.isArray(destinations)) return googleError(400, "INVALID_ARGUMENT", "Invalid JSON payload.");
  const out: any[] = [];
  origins.forEach((o: any, i: number) =>
    destinations.forEach((d: any, j: number) => {
      const e: any = { status: {} };
      if (i) e.originIndex = i;
      if (j) e.destinationIndex = j;
      if (/atlantis/i.test(d.waypoint?.address ?? "")) e.condition = "ROUTE_NOT_FOUND";
      else {
        e.condition = "ROUTE_EXISTS";
        const steps = Math.abs(i - j) + 1;
        e.distanceMeters = 1000 * steps;
        e.duration = `${120 * steps}s`;
      }
      out.push(e);
    }),
  );
  return Response.json(out.reverse()); // Routes streams elements in no set order
}

export function startFakeGoogleMaps() {
  return startFakeHttp((req) => {
    if (req.method === "GET" && req.path === "/maps/api/geocode/json") return geocodeAnswer(req.query);
    if (req.method === "POST" && req.path === "/distanceMatrix/v2:computeRouteMatrix") return matrix(req);
    return googleError(404, "NOT_FOUND", "Not Found");
  });
}

if (import.meta.main) {
  const fake = startFakeGoogleMaps();
  console.log(`fake Google Maps on ${fake.url}  (key: ${FAKE_KEY})`);
}
