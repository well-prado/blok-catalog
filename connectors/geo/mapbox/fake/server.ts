// A fake Mapbox Geocoding API v6 (forward and reverse) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the mapbox connection's apiBase and accessToken)
// Answers follow v6's documented shape: a GeoJSON FeatureCollection whose features carry properties.full_address,
// properties.coordinates and properties.context; failures are {message} with 401, 403, 404, 422 or 429.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "pk.fake-mapbox-token";
export const PAULISTA = { lat: -23.561414, lng: -46.655881 };

const paulista = {
  type: "Feature",
  id: "dXJuOm1ieGFkcjpmYWtl",
  geometry: { type: "Point", coordinates: [PAULISTA.lng, PAULISTA.lat] },
  properties: {
    mapbox_id: "dXJuOm1ieGFkcjpmYWtl",
    feature_type: "address",
    full_address: "Avenida Paulista 1578, Bela Vista, São Paulo - São Paulo, 01310-200, Brazil",
    name: "Avenida Paulista 1578",
    name_preferred: "Avenida Paulista 1578",
    place_formatted: "Bela Vista, São Paulo - São Paulo, 01310-200, Brazil",
    coordinates: { longitude: PAULISTA.lng, latitude: PAULISTA.lat, accuracy: "rooftop" },
    context: {
      address: { mapbox_id: "a1", address_number: "1578", street_name: "Avenida Paulista", name: "Avenida Paulista 1578" },
      street: { mapbox_id: "s1", name: "Avenida Paulista" },
      neighborhood: { mapbox_id: "n1", name: "Bela Vista" },
      postcode: { mapbox_id: "p1", name: "01310-200" },
      place: { mapbox_id: "c1", name: "São Paulo", wikidata_id: "Q174" },
      region: { mapbox_id: "r1", name: "São Paulo", region_code: "SP", region_code_full: "BR-SP" },
      country: { mapbox_id: "k1", name: "Brazil", country_code: "BR", country_code_alpha_3: "BRA" },
    },
  },
};

const collection = (features: unknown[]) =>
  Response.json({ type: "FeatureCollection", features, attribution: "NOTICE: © 2026 Mapbox and its suppliers." });
const refuse = (status: number, message: string) => Response.json({ message }, { status });

export function startFakeMapbox() {
  return startFakeHttp((req) => {
    const m = /^\/search\/geocode\/v6\/(forward|reverse)$/.exec(req.path);
    if (!m || req.method !== "GET") return refuse(404, "Not Found");
    const token = req.query.get("access_token");
    if (!token) return refuse(401, "Not Authorized - No Token");
    if (token !== FAKE_TOKEN) return refuse(401, "Not Authorized - Invalid Token");
    if (m[1] === "forward") {
      const q = req.query.get("q");
      if (!q) return refuse(422, "Query required for forward geocoding.");
      return collection(/atlantis/i.test(q) ? [] : [paulista]);
    }
    const lng = Number(req.query.get("longitude"));
    const lat = Number(req.query.get("latitude"));
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat) > 90) return refuse(422, "Invalid coordinates.");
    return collection(lat === 0 && lng === 0 ? [] : [paulista]); // the middle of the ocean has no address
  });
}

if (import.meta.main) {
  const fake = startFakeMapbox();
  console.log(`fake Mapbox on ${fake.url}  (token: ${FAKE_TOKEN})`);
}
