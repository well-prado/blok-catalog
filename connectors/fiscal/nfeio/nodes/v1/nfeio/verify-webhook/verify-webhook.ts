// nfeio/verify-webhook@1: NFE.io signs a webhook in X-Hub-Signature (read from `headers` in any case) as sha1= and the
// HMAC-SHA1 of the raw body with the webhook's secret, in hex (NFE.io sends it upper case). Compared in constant time.
// NFE.io signs no timestamp, so a captured notification can be replayed: deduplicate by the X-Hook-Id header.
import { createHmac, timingSafeEqual } from "node:crypto";
import { type Ctx, fail } from "../lib/client.ts";

// One header by name, whatever case the caller's map uses; the first value when it is a list.
function header(headers: unknown, name: string): string | null {
  if (!headers || typeof headers !== "object" || Array.isArray(headers)) return null;
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() !== name) continue;
    const s = Array.isArray(v) ? v[0] : v;
    return typeof s === "string" ? s : null;
  }
  return null;
}

export default async function execute(input: { headers: Record<string, unknown>; rawBody: string }, ctx: Ctx) {
  const secret = ctx.connections?.nfeio?.webhookSecret;
  if (!secret) throw fail("unauthorized", "the nfeio connection has no webhookSecret field");
  const m = /^sha1=([0-9a-fA-F]{40})$/.exec(header(input.headers, "x-hub-signature")?.trim() ?? "");
  const want = createHmac("sha1", secret).update(input.rawBody, "utf8").digest("hex");
  if (!m || !timingSafeEqual(Buffer.from(m[1]!.toLowerCase()), Buffer.from(want)))
    throw fail("invalid_signature", "the X-Hub-Signature header does not match the body");
  return { valid: true as const };
}
