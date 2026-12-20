// The one place the mercadopago nodes talk HTTP to Mercado Pago (plain fetch, no SDK). Every write carries
// X-Idempotency-Key = ctx.stepKey, so a retried or replayed step answers what the first start made and never charges or
// refunds twice; that is why `timeout` (the answer was lost, the effect may have happened) is retryable here.
// Never put the access token or a request body in an error message.
import { randomUUID } from "node:crypto";

export type Conn = { accessToken?: string; webhookSecret?: string; apiBase?: string };
export type Ctx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { mercadopago?: Conn };
};

const TIMEOUT_MS = 30_000;
// Errors raised before a byte reaches Mercado Pago: nothing was done.
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// Mercado Pago's own words: its message, then each cause's description.
export function said(body: any, status: number) {
  const causes = (Array.isArray(body?.cause) ? body.cause : [])
    .map((c: any) => (c?.description ? `${c.code ?? ""} ${c.description}`.trim() : ""))
    .filter(Boolean);
  const head = typeof body?.message === "string" && body.message ? body.message : `HTTP ${status}`;
  return [head, ...causes.filter((c: string) => !c.endsWith(head))].join(" | ");
}

function raiseStatus(status: number, body: any): never {
  const m = said(body, status);
  if (status === 400 || status === 422) throw fail("invalid_input", m);
  if (status === 401) throw fail("unauthorized", `Mercado Pago refused the access token: ${m}`);
  if (status === 403) throw fail("forbidden", m);
  if (status === 404) throw fail("not_found", m);
  if (status === 409) throw fail("conflict", m);
  if (status === 429) throw fail("rate_limited", `Mercado Pago answered 429 (too many requests); nothing was done: ${m}`);
  if (status >= 500) throw fail("upstream_unavailable", `Mercado Pago answered ${status}: ${m}`);
  throw fail("invalid_input", m);
}

export function mercadopago(ctx: Ctx) {
  const conn = ctx.connections?.mercadopago;
  if (!conn?.accessToken) throw new Error("the mercadopago connection has no accessToken field");
  const base = (conn.apiBase ?? "https://api.mercadopago.com").replace(/\/+$/, "");
  const token = conn.accessToken;

  // A 2xx body, or the contract's error. `idempotencyKey` set: a write; a lost answer is `timeout` (retry is safe).
  async function call(method: "GET" | "POST", path: string, body?: unknown, idempotencyKey?: string): Promise<any> {
    const headers: Record<string, string> = { authorization: `Bearer ${token}`, "user-agent": "blok-catalog-mercadopago" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (idempotencyKey) headers["x-idempotency-key"] = idempotencyKey;
    let r: Response;
    let text: string;
    try {
      r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
      text = await r.text();
    } catch (e: any) {
      const label = e?.name === "TimeoutError" ? "timeout" : String(e?.code ?? e?.name ?? "error");
      if (NEVER_LEFT.has(e?.code)) throw fail("upstream_unavailable", `Mercado Pago could not be reached (${label}); nothing was sent`);
      if (method === "GET") throw fail(e?.name === "TimeoutError" ? "timeout" : "upstream_unavailable", `Mercado Pago did not answer (${label})`);
      throw fail("timeout", `Mercado Pago did not answer (${label}); it may have acted: a retry with the same step key answers what it made`);
    }
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {}
    if (r.ok) {
      if (!parsed || typeof parsed !== "object") {
        if (method === "GET") throw fail("upstream_unavailable", `Mercado Pago answered ${r.status} with an unreadable body`);
        throw fail("timeout", `Mercado Pago answered ${r.status} with an unreadable body; it may have acted: a retry with the same step key answers what it made`);
      }
      return parsed;
    }
    raiseStatus(r.status, parsed);
  }

  return { call };
}

// The step key, or (outside a run, where there is none) a fresh key: then a caller's own retry is not protected.
export const idempotencyKey = (ctx: Ctx) => (typeof ctx.stepKey === "string" && ctx.stepKey ? ctx.stepKey : `blok-${randomUUID()}`);

// Integer cents to Mercado Pago's decimal amount, digit by digit (1999 -> 19.99, 10 -> 0.1): never a float product.
export function toAmount(cents: unknown, field = "amountCents"): number {
  if (typeof cents !== "number" || !Number.isSafeInteger(cents) || cents < 1) throw fail("invalid_input", `${field} must be a positive whole number of cents`);
  const s = String(cents).padStart(3, "0");
  return Number(`${s.slice(0, -2)}.${s.slice(-2)}`);
}

// Mercado Pago's decimal amount back to integer cents, exactly (19.99 -> 1999), read from its decimal text.
export function toCents(amount: unknown): number | null {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return null;
  if (amount < 0) return null;
  const [whole, frac = "00"] = amount.toFixed(2).split(".");
  return Number(whole) * 100 + Number(frac);
}

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

// A Mercado Pago payment as the nodes answer it (payment/charge@1 and payment/get@1 shape, and more).
export function toPayment(p: any) {
  const out: Record<string, unknown> = {
    id: String(p.id),
    status: String(p.status),
    provider: "mercadopago",
    providerStatusDetail: p.status_detail == null ? null : String(p.status_detail),
    amountCents: toCents(p.transaction_amount),
    refundedCents: toCents(p.transaction_amount_refunded) ?? 0,
    paymentMethodId: p.payment_method_id == null ? null : String(p.payment_method_id),
    paymentTypeId: p.payment_type_id == null ? null : String(p.payment_type_id),
    externalReference: p.external_reference == null ? null : String(p.external_reference),
    dateCreated: p.date_created == null ? null : String(p.date_created),
    dateApproved: p.date_approved == null ? null : String(p.date_approved),
  };
  const pix = p.point_of_interaction?.transaction_data;
  if (str(pix?.qr_code)) {
    out.pix = { copyPaste: pix.qr_code, ...(str(pix.qr_code_base64) && { qrCode: pix.qr_code_base64 }), ...(str(p.date_of_expiration) && { expiresAt: p.date_of_expiration }) };
    if (str(pix.ticket_url)) out.checkoutUrl = pix.ticket_url;
  }
  const line = str(p.transaction_details?.digitable_line) ?? str(p.barcode?.content);
  const url = str(p.transaction_details?.external_resource_url);
  if (p.payment_type_id === "ticket" || line || url) {
    out.boleto = { ...(line && { line }), ...(url && { url }), ...(str(p.barcode?.content) && { barcode: p.barcode.content }), ...(str(p.date_of_expiration) && { expiresAt: p.date_of_expiration }) };
  }
  return out;
}

