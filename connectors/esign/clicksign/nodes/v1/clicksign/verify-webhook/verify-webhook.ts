// clicksign/verify-webhook@1: the Content-Hmac header is "sha256=" + hex(HMAC-SHA256(secret, raw body)). Compared in
// constant time; a signature that does not verify answers {valid: false} and nothing from the body. Changes nothing.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { ClicksignCtx } from "../lib/client.ts";

type Input = { payload: string; signature: string | null };
type Output = { valid: boolean; event?: string; payload?: unknown };

export default async function execute(input: Input, ctx: ClicksignCtx): Promise<Output> {
  const secret = ctx.connections?.clicksign?.webhookSecret;
  if (!secret) throw new Error("the clicksign connection has no webhookSecret field");
  const m = /^\s*sha256=([0-9a-f]{64})\s*$/i.exec(input.signature ?? "");
  if (!m) return { valid: false };
  const expected = createHmac("sha256", secret).update(input.payload, "utf8").digest();
  if (!timingSafeEqual(Buffer.from(m[1]!, "hex"), expected)) return { valid: false };

  let body: any = null;
  try {
    body = JSON.parse(input.payload);
  } catch {}
  return {
    valid: true,
    ...(typeof body?.event?.name === "string" ? { event: body.event.name } : {}),
    ...(body !== null ? { payload: body } : {}),
  };
}
