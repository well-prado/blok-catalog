// openrouteservice/plan-visits@1: Shares visits among vehicles and puts them in the best order.
import { call, type Ctx, lngLat } from "../lib/client.ts";

type Input = {
  vehicles: { id: number; start: { lat: number; lng: number }; end?: { lat: number; lng: number }; capacity?: number; hours?: { from: number; to: number } }[];
  visits: { id: number; lat: number; lng: number; seconds?: number; amount?: number; between?: { from: number; to: number } }[];
  profile?: "driving-car" | "driving-hgv" | "cycling-regular" | "cycling-road" | "cycling-mountain" | "cycling-electric" | "foot-walking" | "foot-hiking" | "wheelchair";
};
type Output = {
  routes: { vehicleId: number; seconds: number; visits: { id: number; arrival: number }[] }[];
  left: number[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const window = (w?: { from: number; to: number }) => w && [w.from, w.to];
  const { data } = await call(ctx, "POST", "/vroom/v0", {
    json: {
      vehicles: input.vehicles.map((v) => ({
        id: v.id, profile: input.profile ?? "driving-car", start: lngLat(v.start), end: v.end && lngLat(v.end), capacity: v.capacity === undefined ? undefined : [v.capacity], time_window: window(v.hours),
      })),
      jobs: input.visits.map((j) => ({
        id: j.id, location: lngLat(j), service: j.seconds, delivery: input.vehicles.some((v) => v.capacity !== undefined) ? [j.amount ?? 0] : undefined, time_windows: j.between && [window(j.between)],
      })),
    },
  });
  return {
    routes: data.routes.map((r: any) => ({ vehicleId: r.vehicle, seconds: r.duration, visits: r.steps.filter((x: any) => x.type === "job").map((x: any) => ({ id: x.id ?? x.job, arrival: x.arrival })) })),
    left: data.unassigned.map((x: any) => x.id),
  };
}
