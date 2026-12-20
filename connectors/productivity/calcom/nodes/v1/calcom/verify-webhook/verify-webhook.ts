// calcom/verify-webhook@1: X-Cal-Signature-256 is hex(HMAC-SHA256(secret, raw body)). Compared in constant time; a
// signature that does not verify answers {valid: false} and nothing from the body. Changes nothing.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { CalcomCtx } from "../lib/client.ts";

type Input = { payload: string; signature: string | null };
type Output = { valid: boolean; event?: string; createdAt?: string; payload?: unknown };

export default async function execute(input: Input, ctx: CalcomCtx): Promise<Output> {
  const secret = ctx.connections?.calcom?.webhookSecret;
  if (!secret) throw new Error("the calcom connection has no webhookSecret field");
  const given = (input.signature ?? "").trim().replace(/^sha256=/i, "");
  if (!/^[0-9a-f]{64}$/i.test(given)) return { valid: false };
  const expected = createHmac("sha256", secret).update(input.payload, "utf8").digest();
  if (!timingSafeEqual(Buffer.from(given, "hex"), expected)) return { valid: false };

  let body: any = null;
  try {
    body = JSON.parse(input.payload);
  } catch {}
  return {
    valid: true,
    ...(typeof body?.triggerEvent === "string" ? { event: body.triggerEvent } : {}),
    ...(typeof body?.createdAt === "string" ? { createdAt: body.createdAt } : {}),
    ...(body?.payload !== undefined ? { payload: body.payload } : {}),
  };
}
