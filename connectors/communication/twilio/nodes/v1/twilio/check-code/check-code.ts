// twilio/check-code@1: Checks the code a person typed against the one twilio/send-code@1 sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { serviceSid: string; to: string; code: string };
type Output = { approved: boolean; reason: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    const { data } = await call(ctx, "POST", `/v2/Services/${encodeURIComponent(input.serviceSid)}/VerificationCheck`, { form: { To: input.to, Code: input.code } });
    return data.status === "approved" ? { approved: true, reason: null } : { approved: false, reason: "wrong_code" };
  } catch (e: any) {
    if (e?.code === "not_found") return { approved: false, reason: "expired" }; // Twilio forgets a code once it is used or 10 minutes old
    throw e;
  }
}
