// mercadopago/verify-webhook@1: checks the x-signature of a Mercado Pago webhook. The manifest is
// `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` (a part left out when its value is absent; an alphanumeric data.id
// lower-cased, as Mercado Pago signs it), HMAC-SHA256 with the connection's webhookSecret, compared in constant time.
import { createHmac, timingSafeEqual } from "node:crypto";
import { fail, type Ctx } from "../lib/client";

type Input = { headers: Record<string, unknown>; rawBody: string | Record<string, unknown>; query?: Record<string, string | number>; maxAgeSeconds?: number };

const header = (h: Record<string, unknown>, name: string) => {
  for (const [k, v] of Object.entries(h ?? {})) if (k.toLowerCase() === name) return Array.isArray(v) ? String(v[0] ?? "") : v == null ? null : String(v);
  return null;
};

export function manifest(dataId: string | null, requestId: string | null, ts: string) {
  const id = dataId && /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
  return `${id ? `id:${id};` : ""}${requestId ? `request-id:${requestId};` : ""}ts:${ts};`;
}

export default async function execute(input: Input, ctx: Ctx) {
  const secret = ctx.connections?.mercadopago?.webhookSecret;
  if (!secret) throw new Error("the mercadopago connection has no webhookSecret field");
  const signature = header(input?.headers ?? {}, "x-signature");
  if (!signature) throw fail("invalid_signature", "no x-signature header");
  const parts = new Map<string, string>();
  for (const p of signature.split(",")) {
    const i = p.indexOf("=");
    if (i > 0) parts.set(p.slice(0, i).trim(), p.slice(i + 1).trim());
  }
  const ts = parts.get("ts");
  const v1 = parts.get("v1");
  if (!ts || !/^\d+$/.test(ts) || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) throw fail("invalid_signature", "x-signature has no ts or v1");

  let event: any = null;
  if (input.rawBody && typeof input.rawBody === "object") event = input.rawBody;
  else
    try {
      event = JSON.parse(String(input.rawBody ?? ""));
    } catch {}
  const q = input.query?.["data.id"] ?? input.query?.["id"];
  const dataId = q != null && String(q) ? String(q) : event?.data?.id != null ? String(event.data.id) : null;
  const requestId = header(input.headers ?? {}, "x-request-id");

  const want = createHmac("sha256", secret).update(manifest(dataId, requestId, ts)).digest();
  const got = Buffer.from(v1, "hex");
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "x-signature does not match");

  if (input.maxAgeSeconds !== undefined) {
    const n = Number(ts);
    const seconds = n > 1e12 ? n / 1000 : n; // Mercado Pago has sent ts in seconds and in milliseconds
    if (Math.abs(Date.now() / 1000 - seconds) > input.maxAgeSeconds) throw fail("invalid_signature", `x-signature ts is more than ${input.maxAgeSeconds} s away`);
  }
  const s = (v: unknown) => (typeof v === "string" && v ? v : null);
  return { valid: true as const, event, dataId: dataId ?? "", type: s(event?.type) ?? s(input.query?.type), action: s(event?.action), requestId, ts };
}
