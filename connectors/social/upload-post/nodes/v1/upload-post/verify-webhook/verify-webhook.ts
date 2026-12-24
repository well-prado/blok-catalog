// upload-post/verify-webhook@1: Checks Upload-Post's signature over the raw body and answers how a post went on
// one platform.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; timestamp: string; body: string };
type Output = {
  type: string;
  requestId: string | null;
  jobId: string | null;
  reference: string | null;
  profile: string | null;
  platform: string | null;
  success: boolean | null;
  url: string | null;
  error: string | null;
  event: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.["upload-post"]?.webhookSecret;
  if (!secret) throw new Error("the upload-post connection has no webhookSecret field");
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(`${input.timestamp}.${input.body}`).digest("hex")}`);
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Upload-Post-Signature does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(input.timestamp) * 1000) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return {
    type: String(event?.event ?? ""), requestId: event?.request_id ?? null, jobId: event?.job_id ?? null, reference: event?.external_id ?? null,
    profile: event?.profile_username ?? null, platform: event?.platform ?? null, success: event?.result?.success ?? null, url: event?.result?.url ?? null,
    error: event?.result?.error ?? null, event,
  };
}
