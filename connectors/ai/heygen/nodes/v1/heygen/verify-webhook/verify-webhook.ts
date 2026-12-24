// heygen/verify-webhook@1: Checks the signature of a call to a webhook endpoint registered at HeyGen, and answers
// its event.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = {
  type: string;
  videoId: string | null;
  videoUrl: string | null;
  reference: string | null;
  data: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.heygen?.webhookSecret;
  if (!secret) throw new Error("the heygen connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(input.body).digest("hex"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return {
    type: String(event?.event_type ?? ""), videoId: event?.event_data?.video_id ?? null, videoUrl: event?.event_data?.url ?? null,
    reference: event?.event_data?.callback_id ?? null, data: event?.event_data ?? null,
  };
}
