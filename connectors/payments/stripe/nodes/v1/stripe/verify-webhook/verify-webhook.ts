// stripe/verify-webhook@1: checks the Stripe-Signature header (t=<unix>,v1=<hex>[,v1=...][,v0=...]): the timestamp
// within the tolerance, and an HMAC-SHA256 of "<t>.<payload>" under the webhook secret equal, in constant time, to any
// v1 (Stripe sends one per secret while a secret rolls); implements payment/verify-webhook@1, so it also takes the
// request's headers and raw body. Changes nothing.
import { createHmac, timingSafeEqual } from "node:crypto";
import { type Ctx, fail } from "../lib/client";

type Input = {
  payload?: string;
  signature?: string | null;
  headers?: Record<string, unknown>;
  rawBody?: string;
  toleranceSeconds?: number;
};

const bad = (why: string) => fail("invalid_signature", `Stripe-Signature does not verify: ${why}`);

// The Stripe-Signature header from a headers object, whatever its case.
function headerOf(headers: Record<string, unknown> | undefined) {
  const v = Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === "stripe-signature")?.[1];
  return Array.isArray(v) ? String(v[0] ?? "") : typeof v === "string" ? v : null;
}

export default async function execute(input: Input, ctx: Ctx) {
  const secret = ctx.connections?.stripe?.webhookSecret;
  if (!secret) throw fail("unauthorized", "the stripe connection has no webhookSecret field");
  const payload = input.payload ?? input.rawBody;
  const signature = input.signature !== undefined ? input.signature : headerOf(input.headers);
  if (payload === undefined) throw bad("no payload (the raw body)");

  const parts = (signature ?? "").split(",").map((p) => p.trim().split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const given = parts.filter(([k, v]) => k === "v1" && /^[0-9a-f]{64}$/i.test(v ?? "")).map(([, v]) => Buffer.from(v!, "hex"));
  if (!Number.isInteger(t)) throw bad("no timestamp");
  if (!given.length) throw bad("no v1 signature");
  if (Math.abs(Date.now() / 1000 - t) > (input.toleranceSeconds ?? 300)) throw bad("the timestamp is outside the tolerance");

  const expected = createHmac("sha256", secret).update(`${t}.${payload}`).digest();
  if (!given.some((g) => timingSafeEqual(g, expected))) throw bad("no v1 signature matches");

  let event: any = null;
  try {
    event = JSON.parse(payload);
  } catch {}
  return {
    verified: true as const,
    valid: true as const,
    event,
    eventId: typeof event?.id === "string" ? event.id : null,
    type: typeof event?.type === "string" ? event.type : null,
    created: Number.isInteger(event?.created) ? event.created : null,
    livemode: typeof event?.livemode === "boolean" ? event.livemode : null,
    objectId: typeof event?.data?.object?.id === "string" ? event.data.object.id : null,
  };
}
