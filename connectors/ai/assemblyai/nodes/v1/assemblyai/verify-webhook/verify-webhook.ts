// assemblyai/verify-webhook@1: Checks that a webhook carries the connection's webhookSecret and answers which
// transcription ended.
import { fail, type Ctx } from "../lib/client.ts";
import { timingSafeEqual } from "node:crypto";

type Input = { secret: string; body: string };
type Output = { transcriptId: string; state: "succeeded" | "failed" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.assemblyai?.webhookSecret;
  if (!secret) throw new Error("the assemblyai connection has no webhookSecret field");
  const want = Buffer.from(secret);
  const got = Buffer.from(input.secret);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Webhook-Secret is not the connection's");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  if (typeof event?.transcript_id !== "string") throw fail("invalid_input", "the body names no transcript_id");
  return { transcriptId: event.transcript_id, state: event.status === "completed" ? "succeeded" : "failed" };
}
