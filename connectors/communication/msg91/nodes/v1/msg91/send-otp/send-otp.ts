// msg91/send-otp@1: Makes a one-time code and sends it by SMS; MSG91 keeps it for check-otp.
// MSG91 takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  templateId: string;
  to: string;
  digits?: number;
  expiresInMinutes?: number;
  variables?: Record<string, unknown>;
};
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/otp", {
    query: { template_id: input.templateId, mobile: input.to, otp_length: input.digits, otp_expiry: input.expiresInMinutes }, json: input.variables ?? {}, write: true,
  });
  return { status: "sent", id: String(data.request_id ?? "") };
}
