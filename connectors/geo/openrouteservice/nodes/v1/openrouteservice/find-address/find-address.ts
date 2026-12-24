// openrouteservice/find-address@1: Finds what is at a point.
import { call, type Ctx, pointOf } from "../lib/client.ts";

type Input = { lat: number; lng: number; limit?: number };
type Output = { places: { label: string; lat: number; lng: number; kind: string; meters: number | null }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/pelias/v1/reverse", { query: { "point.lat": input.lat, "point.lon": input.lng, size: input.limit } });
  return {
    places: data.features.map((f: any) => ({
      label: f.properties.label, ...pointOf(f.geometry.coordinates), kind: f.properties.layer, meters: typeof f.properties.distance === "number" ? f.properties.distance * 1000 : null,
    })),
  };
}
