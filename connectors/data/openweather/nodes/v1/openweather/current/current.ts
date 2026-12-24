// openweather/current@1: The weather at a point now.
import { call, type Ctx } from "../lib/client.ts";

type Input = { lat: number; lon: number; units?: "metric" | "imperial" | "standard"; lang?: string };
type Output = {
  condition: string;
  description: string;
  temperature: number;
  feelsLike: number;
  humidity: number;
  windSpeed: number;
  observedAt: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/data/2.5/weather", { query: { lat: input.lat, lon: input.lon, units: input.units ?? "metric", lang: input.lang } });
  return {
    condition: data.weather[0].main, description: data.weather[0].description, temperature: data.main.temp, feelsLike: data.main.feels_like,
    humidity: data.main.humidity, windSpeed: data.wind?.speed ?? 0, observedAt: data.dt,
  };
}
