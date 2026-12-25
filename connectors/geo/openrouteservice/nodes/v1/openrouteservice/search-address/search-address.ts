// openrouteservice/search-address@1: Finds an address or a place, with its coordinates.
import { call, type Ctx, pointOf } from "../lib/client.ts";

type Input = { text: string; country?: string; near?: { lat: number; lng: number }; limit?: number };
type Output = { places: { label: string; lat: number; lng: number; kind: string; confidence: number | null }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/pelias/v1/search", {
    query: { text: input.text, "boundary.country": input.country, "focus.point.lat": input.near?.lat, "focus.point.lon": input.near?.lng, size: input.limit },
  });
  return { places: data.features.map((f: any) => ({ label: f.properties.label, ...pointOf(f.geometry.coordinates), kind: f.properties.layer, confidence: f.properties.confidence ?? null })) };
}
