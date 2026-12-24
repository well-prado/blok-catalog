// vapi/verify-webhook@1: Checks that an event comes from your Vapi server credential and answers it: a call's end,
// a new state, or the tools the assistant calls.
import { call, fail, type Ctx, callOf } from "../lib/client.ts";
import { createHash, timingSafeEqual } from "node:crypto";

type Input = { secret: string; body: string };
type Output = {
  type: string;
  call: { callId: string; state: string; ended: boolean; endedReason: string | null; customerNumber: string | null; startedAt: string | null; endedAt: string | null; costUsd: number | null; summary: string | null; success: string | null; transcript: string | null; recordingUrl: string | null; structuredData: unknown };
  toolCalls: { id: string; name: string; arguments: unknown }[];
  message: unknown;
};

const digest = (text: string) => createHash("sha256").update(text).digest(); // the same length whatever comes, for the constant-time comparison

// The report says these beside the call, not in it.
const pick = (m: any) => Object.fromEntries(["endedReason", "startedAt", "endedAt", "cost"].filter((k) => m?.[k] !== undefined).map((k) => [k, m[k]]));
const argumentsOf = (t: any) => {
  const given = t.function?.arguments ?? t.arguments ?? {};
  try {
    return typeof given === "string" ? JSON.parse(given) : given;
  } catch {
    return given;
  }
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.vapi?.webhookSecret;
  if (!secret) throw new Error("the vapi connection has no webhookSecret field");
  if (!timingSafeEqual(digest(input.secret), digest(secret))) throw fail("invalid_signature", "the secret is not the connection's webhookSecret");
  let event: any;
  try {
    event = JSON.parse(input.body)?.message;
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return {
    type: String(event?.type ?? ""),
    call: callOf({ customer: event?.customer, ...event?.call, ...(event?.status ? { status: event.status } : {}), ...pick(event) }, event?.analysis, event?.artifact),
    toolCalls: (event?.toolCallList ?? []).map((t: any) => ({ id: t.id, name: t.function?.name ?? t.name ?? "", arguments: argumentsOf(t) })),
    message: event ?? null,
  };
}
