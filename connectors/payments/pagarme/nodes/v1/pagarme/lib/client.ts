// The one place the pagarme nodes talk HTTP to Pagar.me (Core API v5). Basic auth with the secret key as the user and
// an empty password. A write sends ctx.stepKey as Idempotency-Key, so a retried step gets Pagar.me's first answer back.
// Every failure becomes one of the catalog's common codes; a message never carries the key, a header or a body sent.
import { createHash, timingSafeEqual } from "node:crypto";

export type Conn = { secretKey?: string; apiBase?: string; webhookUser?: string; webhookPassword?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { pagarme?: Conn } };

const TIMEOUT_MS = 10_000;
const CARD_TIMEOUT_MS = 40_000; // an order with a card waits for the acquirer

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// Pagar.me's error body: {message, errors: {"order.customer.name": ["The name field is required."]}}.
function said(body: any, status: number) {
  const fields = body?.errors && typeof body.errors === "object" ? Object.entries(body.errors).map(([k, v]) => `${k}: ${[v].flat().join(" ")}`) : [];
  const text = [typeof body?.message === "string" ? body.message : "", ...fields].filter(Boolean).join(" | ");
  return (text || `HTTP ${status}`).slice(0, 500);
}

export function pagarme(ctx: Ctx) {
  const conn = ctx.connections?.pagarme;
  if (!conn?.secretKey) throw fail("unauthorized", "the pagarme connection has no secretKey field");
  const base = (conn.apiBase ?? "https://api.pagar.me/core/v5").replace(/\/+$/, "");
  const auth = `Basic ${Buffer.from(`${conn.secretKey}:`).toString("base64")}`;

  async function call(method: string, path: string, body?: unknown, idempotencyKey?: string | null, timeoutMs = TIMEOUT_MS): Promise<any> {
    const headers: Record<string, string> = { authorization: auth, accept: "application/json", "user-agent": "blok-catalog-pagarme" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
    let res: Response;
    let text: string;
    try {
      res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Pagar.me did not answer within ${timeoutMs / 1000} s`);
      throw fail("upstream_unavailable", `Pagar.me could not be reached or dropped the connection (${String(e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "error")})`);
    }
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {}
    if (res.ok) {
      if (!parsed || typeof parsed !== "object") throw fail("upstream_unavailable", `Pagar.me answered HTTP ${res.status} without a JSON body`);
      return parsed;
    }
    const s = res.status;
    if (s === 401) throw fail("unauthorized", "Pagar.me refused the secret key (HTTP 401)");
    if (s === 403) throw fail("forbidden", "Pagar.me refused the request (HTTP 403: blocked by IP or domain allowlist)");
    if (s === 404) throw fail("not_found", said(parsed, s));
    if (s === 409) throw fail("conflict", said(parsed, s));
    if (s === 412) throw fail("provider_rejected", said(parsed, s));
    if (s === 429) throw fail("rate_limited", "Pagar.me answered 429 (too many requests)");
    if (s >= 500) throw fail("upstream_unavailable", `Pagar.me answered HTTP ${s}`);
    throw fail("invalid_input", said(parsed, s));
  }

  return { call, CARD_TIMEOUT_MS };
}

// A charge's status in the payment/* family: pending, processing, paid, partially_refunded, refunded, canceled,
// failed, chargeback. Pagar.me's own is kept in providerStatus.
export function normalStatus(ch: any): string {
  const s = String(ch?.status ?? "");
  const amount = Number(ch?.amount ?? 0);
  const canceled = Number(ch?.canceled_amount ?? 0);
  const wasPaid = Number(ch?.paid_amount ?? 0) > 0 || !!ch?.paid_at;
  if (s === "chargedback") return "chargeback";
  if (s === "failed") return "failed";
  if (s === "canceled") return wasPaid ? "refunded" : "canceled";
  if (s === "paid" || s === "overpaid" || s === "underpaid") return canceled <= 0 ? "paid" : canceled >= amount ? "refunded" : "partially_refunded";
  if (s === "processing") return "processing";
  return "pending";
}

const METHOD: Record<string, string> = { pix: "pix", boleto: "boleto", credit_card: "card" };
const str = (x: unknown) => (typeof x === "string" && x ? x : null);
const cents = (x: unknown) => (Number.isInteger(x) ? (x as number) : 0);

// The charge as every pagarme node answers it (payment/charge@1 and payment/get@1 shape).
export function toCharge(ch: any, orderId?: string | null) {
  const lt = ch?.last_transaction ?? {};
  const method = METHOD[String(ch?.payment_method)] ?? String(ch?.payment_method ?? "");
  return {
    id: String(ch.id),
    orderId: str(orderId) ?? str(ch?.order?.id),
    code: str(ch?.code),
    status: normalStatus(ch),
    provider: "pagarme" as const,
    providerStatus: String(ch?.status ?? ""),
    method,
    amountCents: cents(ch?.amount),
    paidCents: cents(ch?.paid_amount),
    refundedCents: cents(ch?.canceled_amount),
    currency: String(ch?.currency ?? "BRL"),
    pix: method === "pix" ? { copyPaste: str(lt.qr_code), qrCode: str(lt.qr_code_url), expiresAt: str(lt.expires_at) } : null,
    boleto: method === "boleto" ? { line: str(lt.line), url: str(lt.url), pdf: str(lt.pdf), dueAt: str(lt.due_at) ?? str(ch?.due_at) } : null,
    card: method === "card" ? { brand: str(lt.card?.brand), lastFour: str(lt.card?.last_four_digits), acquirerMessage: str(lt.acquirer_message) } : null,
  };
}

// Why a failed charge failed, as Pagar.me says it: the acquirer's message, else the gateway's errors.
export function failureText(ch: any) {
  const lt = ch?.last_transaction ?? {};
  const errs = Array.isArray(lt.gateway_response?.errors) ? lt.gateway_response.errors.map((e: any) => e?.message).filter(Boolean) : [];
  return [str(lt.acquirer_message), ...errs, str(lt.status)].filter(Boolean).join(" | ") || "the charge failed";
}

const digest = (s: string) => createHash("sha256").update(s).digest();
export const sameSecret = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));
