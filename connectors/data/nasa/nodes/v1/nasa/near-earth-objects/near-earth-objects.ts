// nasa/near-earth-objects@1: Lists the asteroids that pass near the Earth in up to 7 days, by date.
import { call, type Ctx } from "../lib/client.ts";

type Input = { startDate: string; endDate?: string };
type Output = {
  objects: { id: string; name: string; date: string; hazardous: boolean; minDiameterMeters: number; maxDiameterMeters: number; speedKmh: number; missDistanceKm: number }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/neo/rest/v1/feed", { query: { start_date: input.startDate, end_date: input.endDate } });
  const objects = Object.keys(data.near_earth_objects).sort().flatMap((day) =>
    data.near_earth_objects[day].map((x: any) => {
      const pass = x.close_approach_data[0];
      const { estimated_diameter_min, estimated_diameter_max } = x.estimated_diameter.meters;
      return {
        id: x.id, name: x.name, date: day, hazardous: x.is_potentially_hazardous_asteroid, minDiameterMeters: estimated_diameter_min, maxDiameterMeters: estimated_diameter_max,
        speedKmh: Number(pass.relative_velocity.kilometers_per_hour), missDistanceKm: Number(pass.miss_distance.kilometers),
      };
    }),
  );
  return { objects };
}
