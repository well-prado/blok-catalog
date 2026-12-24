// blotato/cancel-scheduled@1: Cancels a scheduled post.
import { call, type Ctx } from "../lib/client.ts";

type Input = { scheduleId: string };
type Output = { status: "canceled" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/schedules/${encodeURIComponent(input.scheduleId)}`);
  return { status: "canceled" };
}
