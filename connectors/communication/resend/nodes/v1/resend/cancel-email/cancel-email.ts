// resend/cancel-email@1: Cancels an email that was scheduled and has not gone out.
import { call, type Ctx } from "../lib/client.ts";

type Input = { emailId: string };
type Output = { status: "cancelled" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", `/emails/${encodeURIComponent(input.emailId)}/cancel`);
  return { status: "cancelled" };
}
