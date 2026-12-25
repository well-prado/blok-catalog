// open-meteo/get-air-quality@1: Answers the air's pollution and pollen, now and up to 7 days ahead.
import { call, type Ctx, rowsOf, unitsOf } from "../lib/client.ts";

type Input = { lat: number; lng: number; current?: string[]; hourly?: string[]; days?: number; timezone?: string };
type Output = { timezone: string; current: unknown; hourly: unknown[]; units: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v1/air-quality", {
    query: { latitude: input.lat, longitude: input.lng, current: input.current?.join(","), hourly: input.hourly?.join(","), forecast_days: input.days, timezone: input.timezone ?? "auto" },
  });
  return { timezone: data.timezone, current: data.current ?? null, hourly: rowsOf(data.hourly), units: unitsOf(data) };
}
