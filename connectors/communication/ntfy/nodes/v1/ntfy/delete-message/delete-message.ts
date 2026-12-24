// ntfy/delete-message@1: Removes a notification from the phones that got it, or cancels one that is scheduled.
import { call, type Ctx } from "../lib/client.ts";

type Input = { topic: string; sequenceId: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/${input.topic}/${encodeURIComponent(input.sequenceId)}`);
  return { deleted: true };
}
