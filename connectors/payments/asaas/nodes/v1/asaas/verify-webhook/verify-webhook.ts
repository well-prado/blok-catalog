// asaas/verify-webhook@1: Asaas sends a fixed token in the asaas-access-token header, not a signature. It is compared
// with the connection's webhookToken in constant time (digests first: timingSafeEqual needs equal lengths).
import { createHash, timingSafeEqual } from "node:crypto";
import { type Ctx, fail } from "../lib/client";

const digest = (s: string) => createHash("sha256").update(s).digest();

export default async function execute(input: { token: string | null }, ctx: Ctx) {
  const known = ctx.connections?.asaas?.webhookToken;
  if (!known) throw new Error("the asaas connection has no webhookToken field");
  if (!input.token || !timingSafeEqual(digest(input.token), digest(known)))
    throw fail("asaas_bad_signature", "the asaas-access-token header does not match");
  return { verified: true as const };
}
