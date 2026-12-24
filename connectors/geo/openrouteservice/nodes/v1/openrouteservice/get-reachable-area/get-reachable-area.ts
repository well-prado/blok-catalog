// openrouteservice/get-reachable-area@1: Draws the area reached from a point in some minutes or meters.
import { call, fail, type Ctx, lngLat } from "../lib/client.ts";

type Input = {
  profile: "driving-car" | "driving-hgv" | "cycling-regular" | "cycling-road" | "cycling-mountain" | "cycling-electric" | "foot-walking" | "foot-hiking" | "wheelchair";
  from: { lat: number; lng: number };
  minutes?: number[];
  meters?: number[];
  arriving?: boolean;
};
type Output = { areas: { limit: number; geometry: unknown }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (Boolean(input.minutes?.length) === Boolean(input.meters?.length)) throw fail("invalid_input", "give either minutes or meters");
  const unit = input.minutes?.length ? 60 : 1;
  const { data } = await call(ctx, "POST", `/openrouteservice/v2/isochrones/${input.profile}`, {
    json: {
      locations: [lngLat(input.from)], range: (input.minutes?.length ? input.minutes : input.meters!).map((x) => x * unit), range_type: unit === 60 ? "time" : "distance",
      location_type: input.arriving ? "destination" : "start",
    },
  });
  return { areas: data.features.map((f: any) => ({ limit: f.properties.value / unit, geometry: f.geometry })) };
}
