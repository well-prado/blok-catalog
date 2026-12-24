// openweather/find-city@1: Finds the coordinates of a city by name.
import { call, type Ctx } from "../lib/client.ts";

type Input = { name: string };
type Output = { places: { name: string; state: string | null; country: string; lat: number; lon: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/geo/1.0/direct", { query: { q: input.name, limit: 5 } });
  return { places: data.map((p: any) => ({ name: p.name, state: p.state ?? null, country: p.country, lat: p.lat, lon: p.lon })) };
}
