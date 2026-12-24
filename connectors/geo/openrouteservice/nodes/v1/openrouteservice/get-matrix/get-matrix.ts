// openrouteservice/get-matrix@1: Answers the time and distance from each origin to each destination.
import { call, type Ctx, lngLat } from "../lib/client.ts";

type Input = {
  profile: "driving-car" | "driving-hgv" | "cycling-regular" | "cycling-road" | "cycling-mountain" | "cycling-electric" | "foot-walking" | "foot-hiking" | "wheelchair";
  origins: { lat: number; lng: number }[];
  destinations: { lat: number; lng: number }[];
};
type Output = { seconds: ((number | null)[])[]; meters: ((number | null)[])[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const all = [...input.origins, ...input.destinations];
  const { data } = await call(ctx, "POST", `/openrouteservice/v2/matrix/${input.profile}`, {
    json: { locations: all.map(lngLat), sources: input.origins.map((_, k) => k), destinations: input.destinations.map((_, k) => input.origins.length + k), metrics: ["duration", "distance"] },
  });
  return { seconds: data.durations, meters: data.distances };
}
