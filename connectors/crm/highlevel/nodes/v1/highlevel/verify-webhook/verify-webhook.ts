// highlevel/verify-webhook@1: Checks the X-GHL-Signature of a webhook with HighLevel's public key and answers its
// event, parsed.
import { call, fail, type Ctx } from "../lib/client.ts";
import { createPublicKey, verify } from "node:crypto";

type Input = { signature: string; keyId: string; body: string };
type Output = { type: string; event: unknown };

// A key never changes under its id, so one answer is enough for the worker's life.
const keys = new Map<string, string>();

async function publicKey(ctx: Ctx, keyId: string): Promise<string> {
  if (!/^[\w-]{16}$/.test(keyId)) throw fail("invalid_signature", "X-GHL-Signature-Kid is not a key's id");
  const known = keys.get(keyId);
  if (known) return known;
  try {
    const { data } = await call(ctx, "GET", `/marketplace/webhook/verification-key/${keyId}`);
    if (data?.algorithm !== "Ed25519") throw fail("invalid_signature", "HighLevel's key is of a kind this node does not know");
    keys.set(keyId, data.publicKey);
    return data.publicKey;
  } catch (e: any) {
    throw e?.code === "not_found" ? fail("invalid_signature", "HighLevel has no key with this id") : e;
  }
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = createPublicKey(await publicKey(ctx, input.keyId));
  if (!verify(null, Buffer.from(input.body), key, Buffer.from(input.signature, "base64"))) throw fail("invalid_signature", "X-GHL-Signature does not match the body");
  try {
    const event = JSON.parse(input.body);
    return { type: String(event?.type ?? ""), event };
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
}
