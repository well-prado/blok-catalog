// open-meteo/get-forecast@1: Answers the weather now and up to 16 days ahead, a row for each hour or day.
import { call, type Ctx, rowsOf, unitsOf } from "../lib/client.ts";

type Input = {
  lat: number;
  lng: number;
  current?: string[];
  hourly?: string[];
  daily?: string[];
  days?: number;
  pastDays?: number;
  timezone?: string;
  fahrenheit?: boolean;
};
type Output = { timezone: string; current: unknown; hourly: unknown[]; daily: unknown[]; units: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v1/forecast", {
    query: { latitude: input.lat, longitude: input.lng, current: input.current?.join(","), hourly: input.hourly?.join(","), daily: input.daily?.join(","), forecast_days: input.days, past_days: input.pastDays,
      ...(input.fahrenheit ? { temperature_unit: "fahrenheit", wind_speed_unit: "mph", precipitation_unit: "inch" } : {}), timezone: input.timezone ?? "auto" },
  });
  return { timezone: data.timezone, current: data.current ?? null, hourly: rowsOf(data.hourly), daily: rowsOf(data.daily), units: unitsOf(data) };
}
