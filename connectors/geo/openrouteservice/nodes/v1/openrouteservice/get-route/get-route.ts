// openrouteservice/get-route@1: Finds the way through two or more points: its length, time and steps.
import { call, type Ctx, lngLat } from "../lib/client.ts";

type Input = {
  profile: "driving-car" | "driving-hgv" | "cycling-regular" | "cycling-road" | "cycling-mountain" | "cycling-electric" | "foot-walking" | "foot-hiking" | "wheelchair";
  points: { lat: number; lng: number }[];
  language?: string;
  preference?: "recommended" | "fastest" | "shortest";
  avoid?: ("highways" | "tollways" | "ferries" | "fords" | "steps")[];
  steps?: boolean;
};
type Output = {
  meters: number;
  seconds: number;
  steps: { instruction: string; street: string | null; meters: number; seconds: number }[];
  polyline: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/openrouteservice/v2/directions/${input.profile}`, {
    json: {
      coordinates: input.points.map(lngLat), language: input.language, preference: input.preference, instructions: input.steps ?? true, options: input.avoid?.length ? { avoid_features: input.avoid } : undefined,
    },
  });
  const route = data.routes[0];
  return {
    meters: route.summary.distance ?? 0, seconds: route.summary.duration ?? 0, polyline: route.geometry,
    steps: (route.segments ?? []).flatMap((x: any) => x.steps ?? []).map((x: any) => ({ instruction: x.instruction, street: x.name && x.name !== "-" ? x.name : null, meters: x.distance, seconds: x.duration })),
  };
}
