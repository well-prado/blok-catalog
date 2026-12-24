// emelia/verify-email@1: Starts the check of an e-mail address: a quarter of a credit.
// Emelia takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = { email: string };
type Output = { status: "started" | "maybe_started"; jobId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const { data } = await call(ctx, "POST", "/tools/verify/email", { json: { email: input.email }, write: true });
  return { status: "started", jobId: data.jobId };
}
