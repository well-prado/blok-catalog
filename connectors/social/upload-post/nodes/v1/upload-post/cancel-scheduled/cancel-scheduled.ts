// upload-post/cancel-scheduled@1: Cancels a post that is still scheduled.
import { call, type Ctx } from "../lib/client.ts";

type Input = { jobId: string };
type Output = { status: "canceled" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/api/uploadposts/schedule/${encodeURIComponent(input.jobId)}`);
  return { status: "canceled" };
}
