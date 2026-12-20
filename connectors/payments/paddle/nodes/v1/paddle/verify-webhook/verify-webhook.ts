// paddle/verify-webhook@1: checks the Paddle-Signature header (ts=<unix>;h1=<hex>[;h1=...], read from `headers` in any
// case): ts within the tolerance, and an HMAC-SHA256 of "<ts>:<rawBody>" under the destination's secret equal, in
// constant time, to any h1 (more than one while a secret rotates). Changes nothing.
import { createHmac, timingSafeEqual } from "node:crypto";
import { type Ctx, fail } from "../lib/client.ts";

type Input = { headers: Record<string, unknown>; rawBody: string; toleranceSeconds?: number };

const bad = (why: string) => fail("invalid_signature", `Paddle-Signature does not verify: ${why}`);
const str = (v: unknown) => (typeof v === "string" ? v : null);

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

export default async function execute(input: Input, ctx: Ctx) {
  const secret = ctx.connections?.paddle?.webhookSecret;
  if (!secret) throw fail("unauthorized", "the paddle connection has no webhookSecret field");

  const parts = (header(input.headers, "paddle-signature") ?? "").split(";").map((p) => p.trim().split("="));
  const tsText = parts.find(([k]) => k === "ts")?.[1] ?? "";
  const given = parts.filter(([k, v]) => k === "h1" && /^[0-9a-f]{64}$/i.test(v ?? "")).map(([, v]) => Buffer.from(v!, "hex"));
  if (!/^\d{1,12}$/.test(tsText)) throw bad("no ts");
  if (!given.length) throw bad("no h1 signature");

  const expected = createHmac("sha256", secret).update(`${tsText}:${input.rawBody}`).digest();
  if (!given.some((g) => timingSafeEqual(g, expected))) throw bad("no h1 signature matches");
  if (Math.abs(Date.now() / 1000 - Number(tsText)) > (input.toleranceSeconds ?? 300)) throw bad("ts is outside the tolerance");

  let event: any = null;
  try {
    event = JSON.parse(input.rawBody);
  } catch {}
  return {
    valid: true as const,
    event,
    eventId: str(event?.event_id),
    type: str(event?.event_type),
    occurredAt: str(event?.occurred_at),
    notificationId: str(event?.notification_id),
    objectId: str(event?.data?.id),
  };
}
