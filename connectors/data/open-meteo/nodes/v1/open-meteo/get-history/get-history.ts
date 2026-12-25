// open-meteo/get-history@1: Answers the weather of past days, back to 1940.
import { call, type Ctx, rowsOf, unitsOf } from "../lib/client.ts";

type Input = {
  lat: number;
  lng: number;
  from: string;
  to: string;
  hourly?: string[];
  daily?: string[];
  timezone?: string;
};
type Output = { timezone: string; hourly: unknown[]; daily: unknown[]; units: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v1/archive", {
    query: { latitude: input.lat, longitude: input.lng, start_date: input.from, end_date: input.to, hourly: input.hourly?.join(","), daily: input.daily?.join(","), timezone: input.timezone ?? "auto" },
  });
  return { timezone: data.timezone, hourly: rowsOf(data.hourly), daily: rowsOf(data.daily), units: unitsOf(data) };
}
