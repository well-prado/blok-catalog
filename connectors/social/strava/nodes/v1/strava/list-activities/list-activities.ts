// strava/list-activities@1: Lists the athlete's activities, a page at a time.
import { call, type Ctx, activityOf } from "../lib/client.ts";

type Input = { after?: number; before?: number; limit?: number; page?: number };
type Output = {
  activities: { id: string; name: string; sport: string; distance: number; movingTime: number; elapsedTime: number; elevationGain: number; startedAt: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/athlete/activities", { query: { after: input.after, before: input.before, per_page: input.limit ?? 30, page: input.page } });
  return { activities: data.map(activityOf) };
}
