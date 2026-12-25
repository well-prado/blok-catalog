// instantly/verify-email@1: Checks that an address receives mail. Spends a credit; one still pending is read by
// asking again with check.
import { call, type Ctx } from "../lib/client.ts";

type Input = { email: string; check?: boolean };
type Output = { state: "pending" | "verified" | "invalid"; catchAll: boolean | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = input.check
    ? await call(ctx, "GET", `/api/v2/email-verification/${encodeURIComponent(input.email)}`)
    : await call(ctx, "POST", "/api/v2/email-verification", { json: { email: input.email } });
  return { state: data.verification_status, catchAll: typeof data.catch_all === "boolean" ? data.catch_all : null };
}
