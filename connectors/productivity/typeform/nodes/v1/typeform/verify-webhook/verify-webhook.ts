// typeform/verify-webhook@1: Checks the Typeform-Signature of a webhook and answers the response in it.
import { fail, type Ctx, responseOf } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = {
  eventId: string;
  formId: string;
  response: { responseId: string; submittedAt: string; answers: { fieldId: string; ref: string; type: string; value: unknown }[]; hidden: unknown; score: number | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.typeform?.webhookSecret;
  if (!secret) throw new Error("the typeform connection has no webhookSecret field");
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(input.body).digest("base64")}`);
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "Typeform-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  const r = event?.form_response;
  if (!r) throw fail("invalid_input", "there is no form_response in the body");
  return { eventId: event.event_id, formId: r.form_id, response: responseOf(r) };
}
