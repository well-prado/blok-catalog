// msg91/check-otp@1: Checks the code a user typed.
import { call, type Ctx } from "../lib/client.ts";

type Input = { to: string; code: string };
type Output = { valid: boolean; reason: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "GET", "/otp/verify", { query: { otp: input.code, mobile: input.to } });
    return { valid: true, reason: null };
  } catch (e: any) {
    if (e?.code !== "provider_rejected") throw e; // HTTP 200 with type error: a wrong, expired or used code
    return { valid: false, reason: e.message };
  }
}
