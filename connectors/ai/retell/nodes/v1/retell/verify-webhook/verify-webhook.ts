// retell/verify-webhook@1: Checks Retell's signature over the raw body and answers the call it is about.
import { fail, type Ctx, callOf } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = {
  type: string;
  call: { callId: string; agentId: string; kind: string; state: string; ended: boolean; direction: string | null; from: string | null; to: string | null; startedAt: string | null; durationMs: number | null; endedReason: string | null; transcript: string | null; recordingUrl: string | null; summary: string | null; sentiment: string | null; successful: boolean | null; voicemail: boolean | null; extracted: unknown; metadata: unknown };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.retell?.webhookSecret;
  if (!secret) throw new Error("the retell connection has no webhookSecret field");
  const parts = /^v=(\d+),d=(.*)$/.exec(input.signature);
  const want = Buffer.from(createHmac("sha256", secret).update(input.body + (parts?.[1] ?? "")).digest("hex"));
  const same = (x: string) => Buffer.byteLength(x) === want.length && timingSafeEqual(Buffer.from(x), want);
  if (![parts?.[2] ?? ""].some(same)) throw fail("invalid_signature", "X-Retell-Signature does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(parts?.[1])) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { type: String(event?.event ?? ""), call: callOf(event?.call ?? {}) };
}
