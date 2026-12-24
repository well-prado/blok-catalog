// fal/verify-webhook@1: Checks fal's signature over the raw body, with the keys fal publishes, and answers the
// run's result.
import { call, connection, fail, type Ctx } from "../lib/client.ts";
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";

type Input = { requestId: string; userId: string; timestamp: string; signature: string; body: string };
type Output = { runId: string; state: "succeeded" | "failed"; output: unknown; error: string | null };

// fal's public keys, asked for again after an hour, or when none fits and they are over a minute old (fal changes them).
const kept = new Map<string, { at: number; keys: KeyObject[] }>();
const keysOf = async (ctx: Ctx, maxAgeMs: number) => {
  const from = connection(ctx).apiBase ?? "";
  const old = kept.get(from);
  if (old && Date.now() - old.at < maxAgeMs) return old.keys;
  const { data } = await call(ctx, "GET", "/.well-known/jwks.json");
  const keys = (data?.keys ?? []).filter((k: any) => k.kty === "OKP").map((k: any) => createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: k.x }, format: "jwk" }));
  kept.set(from, { at: Date.now(), keys });
  return keys;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (!(Math.abs(now - Number(input.timestamp) * 1000) <= 300_000)) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  const hash = createHash("sha256").update(input.body).digest("hex");
  const signed = Buffer.from([input.requestId, input.userId, input.timestamp, hash].join("\n"));
  const fits = (keys: KeyObject[]) => keys.some((key) => verify(null, signed, key, Buffer.from(input.signature, "hex")));
  if (!fits(await keysOf(ctx, 3_600_000)) && !fits(await keysOf(ctx, 60_000))) throw fail("invalid_signature", "X-Fal-Webhook-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { runId: String(event?.request_id ?? ""), state: event?.status === "OK" ? "succeeded" : "failed", output: event?.payload ?? null, error: event?.error ?? event?.payload_error ?? null };
}
