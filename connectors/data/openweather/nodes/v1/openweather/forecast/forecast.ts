// openweather/forecast@1: The next 5 days at a point, every 3 hours.
import { call, type Ctx } from "../lib/client.ts";

type Input = { lat: number; lon: number; units?: "metric" | "imperial" | "standard"; lang?: string };
type Output = {
  city: string;
  entries: { at: number; condition: string; description: string; temperature: number; rainChance: number; rainMm: number }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/data/2.5/forecast", { query: { lat: input.lat, lon: input.lon, units: input.units ?? "metric", lang: input.lang } });
  const entries = data.list.map((x: any) => ({
    at: x.dt, condition: x.weather[0].main, description: x.weather[0].description, temperature: x.main.temp,
    rainChance: x.pop ?? 0, rainMm: x.rain?.["3h"] ?? 0,
  }));
  return { city: data.city?.name ?? "", entries };
}
