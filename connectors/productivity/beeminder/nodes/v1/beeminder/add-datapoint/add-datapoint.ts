// beeminder/add-datapoint@1: Adds a datapoint to a goal. A retry of the step adds it once.
import { call, type Ctx } from "../lib/client.ts";

type Input = { goal: string; value: number; comment?: string; at?: number; requestId?: string };
type Output = { id: string; value: number; day: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/goals/${encodeURIComponent(input.goal)}/datapoints.json`, {
    form: { value: input.value, comment: input.comment, timestamp: input.at, requestid: input.requestId ?? ctx.stepKey ?? undefined },
  });
  return { id: data.id, value: data.value, day: data.daystamp };
}
