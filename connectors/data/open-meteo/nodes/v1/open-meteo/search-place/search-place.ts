// open-meteo/search-place@1: Finds a town or a postal code, with its coordinates.
import { call, type Ctx } from "../lib/client.ts";

type Input = { name: string; country?: string; language?: string; limit?: number };
type Output = {
  places: { id: number; name: string; lat: number; lng: number; country: string | null; region: string | null; timezone: string | null; population: number | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v1/search", { query: { name: input.name, countryCode: input.country, language: input.language, count: input.limit } });
  return {
    places: (data.results ?? []).map((p: any) => ({
      id: p.id, name: p.name, lat: p.latitude, lng: p.longitude, country: p.country_code ?? null, region: p.admin1 ?? null, timezone: p.timezone ?? null, population: p.population ?? null,
    })),
  };
}
