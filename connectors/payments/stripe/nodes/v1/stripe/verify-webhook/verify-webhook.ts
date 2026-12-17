// stripe/verify-webhook@1: checks the Stripe-Signature header (t=<unix>,v1=<hex>[,v1=...][,v0=...]): the timestamp
// within the tolerance, and an HMAC-SHA256 of "<t>.<payload>" under the webhook secret equal, in constant time, to any
// v1 (Stripe sends one per secret while a secret rolls). Changes nothing.
import { createHmac, timingSafeEqual } from "node:crypto";
import { type Ctx, fail } from "../lib/client";

type Input = { payload: string; signature: string | null; toleranceSeconds?: number };

const bad = (why: string) => fail("stripe_bad_signature", `Stripe-Signature does not verify: ${why}`);

export default async function execute(input: Input, ctx: Ctx) {
  const secret = ctx.connections?.stripe?.webhookSecret;
  if (!secret) throw new Error("the stripe connection has no webhookSecret field");

  const parts = (input.signature ?? "").split(",").map((p) => p.trim().split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const given = parts.filter(([k, v]) => k === "v1" && /^[0-9a-f]{64}$/i.test(v ?? "")).map(([, v]) => Buffer.from(v!, "hex"));
  if (!Number.isInteger(t)) throw bad("no timestamp");
  if (!given.length) throw bad("no v1 signature");
  if (Math.abs(Date.now() / 1000 - t) > (input.toleranceSeconds ?? 300)) throw bad("the timestamp is outside the tolerance");

  const expected = createHmac("sha256", secret).update(`${t}.${input.payload}`).digest();
  if (!given.some((g) => timingSafeEqual(g, expected))) throw bad("no v1 signature matches");

  let event: any = null;
  try {
    event = JSON.parse(input.payload);
  } catch {}
  return {
    verified: true as const,
    eventId: typeof event?.id === "string" ? event.id : null,
    type: typeof event?.type === "string" ? event.type : null,
    created: Number.isInteger(event?.created) ? event.created : null,
    livemode: typeof event?.livemode === "boolean" ? event.livemode : null,
    objectId: typeof event?.data?.object?.id === "string" ? event.data.object.id : null,
  };
}
