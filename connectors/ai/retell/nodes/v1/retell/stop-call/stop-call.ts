// retell/stop-call@1: Hangs up a call that is under way.
import { call, type Ctx } from "../lib/client.ts";

type Input = { callId: string };
type Output = { status: "stopped" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", `/v2/stop-call/${encodeURIComponent(input.callId)}`);
  return { status: "stopped" };
}
