// strava/create-activity@1: Adds an activity by hand.
// Strava takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, activityOf } from "../lib/client.ts";

type Input = {
  name: string;
  sport: string;
  startedAt: string;
  elapsedTime: number;
  distance?: number;
  description?: string;
  commute?: boolean;
  indoor?: boolean;
};
type Output = {
  status: "created" | "maybe_created";
  activity?: { id: string; name: string; sport: string; distance: number; movingTime: number; elapsedTime: number; elevationGain: number; startedAt: string };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/activities", {
    form: {
      name: input.name, sport_type: input.sport, start_date_local: input.startedAt, elapsed_time: input.elapsedTime, distance: input.distance, description: input.description,
      commute: input.commute === undefined ? undefined : Number(input.commute), trainer: input.indoor === undefined ? undefined : Number(input.indoor),
    },
    write: true,
  });
  return { status: "created", activity: activityOf(data) };
}
