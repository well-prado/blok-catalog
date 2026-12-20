// asaas/verify-webhook@1: Asaas sends a fixed token in the asaas-access-token header, not a signature. It is compared
// with the connection's webhookToken in constant time (digests first: timingSafeEqual needs equal lengths). Implements
// payment/verify-webhook@1: it also takes the request's headers (the token read from them) and rawBody (parsed as the
// event; Asaas signs nothing over it).
import { createHash, timingSafeEqual } from "node:crypto";
import { type Ctx, fail } from "../lib/client";

type Input = { token?: string | null; headers?: Record<string, unknown>; rawBody?: string };

const digest = (s: string) => createHash("sha256").update(s).digest();

// The asaas-access-token header from a headers object, whatever its case.
function headerOf(headers: Record<string, unknown> | undefined) {
  const v = Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === "asaas-access-token")?.[1];
  return Array.isArray(v) ? String(v[0] ?? "") : typeof v === "string" ? v : null;
}

export default async function execute(input: Input, ctx: Ctx) {
  const known = ctx.connections?.asaas?.webhookToken;
  if (!known) throw fail("unauthorized", "the asaas connection has no webhookToken field");
  const token = input.token !== undefined ? input.token : headerOf(input.headers);
  if (!token || !timingSafeEqual(digest(token), digest(known)))
    throw fail("invalid_signature", "the asaas-access-token header does not match");
  let event: unknown = null;
  try {
    event = input.rawBody === undefined ? null : JSON.parse(input.rawBody);
  } catch {}
  return { verified: true as const, valid: true as const, event };
}
