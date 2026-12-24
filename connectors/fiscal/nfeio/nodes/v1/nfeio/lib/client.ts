// The one place the nfeio nodes talk HTTP to NFE.io (API v1, service invoices). The key goes in the Authorization
// header as it is. NFE.io takes no idempotency key: an invoice carries an externalId (a second one with the same
// externalId is refused) and can be read by it, which is how a replayed step finds what an earlier start sent.
// Never put the key, the webhook secret or the Authorization header in an error message.
import { createHash } from "node:crypto";

export type Conn = { apiKey?: string; companyId?: string; webhookSecret?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { nfeio?: Conn } };
export type Res = { status: number; body: any; location: string | null };
export type Status = "processing" | "authorized" | "rejected" | "cancelling" | "cancelled" | "maybe_sent";

const TIMEOUT_MS = 10_000;
export const EXTERNAL = "external:";

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// The invoice's externalId: the input's, else one derived from the step key (the same on every retry and replay).
export function externalIdFor(given: string | undefined, stepKey: string | null | undefined): string | undefined {
  if (given) return given;
  return stepKey ? `blok-${createHash("sha256").update(stepKey).digest("hex").slice(0, 40)}` : undefined;
}

// Centavos as the exact decimal NFE.io takes (4990 -> 49.9), built from digits, never by float division.
export const decimal = (cents: number) => Number(`${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")}`);

const said = (r: Res) =>
  [r.body?.message, ...(Array.isArray(r.body?.errors) ? r.body.errors.map((e: any) => e?.message ?? e) : [])].filter(Boolean).join(" | ") || `HTTP ${r.status}`;

export function nfeio(ctx: Ctx) {
  const conn = ctx.connections?.nfeio;
  if (!conn?.apiKey) throw fail("unauthorized", "the nfeio connection has no apiKey field");
  if (!conn.companyId) throw fail("unauthorized", "the nfeio connection has no companyId field");
  const base = (conn.apiBase ?? "https://api.nfe.io/v1").replace(/\/+$/, "");
  const invoices = `${base}/companies/${encodeURIComponent(conn.companyId)}/serviceinvoices`;
  const apiKey = conn.apiKey;

  async function call(method: string, path: string, body?: unknown, redirect: RequestRedirect = "follow"): Promise<Res> {
    let r: Response;
    let text: string;
    try {
      r = await fetch(invoices + path, {
        method,
        redirect,
        headers: { authorization: apiKey, accept: "application/json", "content-type": "application/json", "user-agent": "blok-catalog-nfeio" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await r.text();
    } catch (e: any) {
      // Never the error's own message: only its name or code.
      if (e?.name === "TimeoutError") throw fail("timeout", `NFE.io did not answer in ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `NFE.io could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
    }
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      if (r.ok) throw fail("upstream_unavailable", `NFE.io answered HTTP ${r.status} with a body that is not JSON`);
    }
    return { status: r.status, body: parsed, location: r.headers.get("location") };
  }

  // The invoice by NFE.io id or external:<externalId>; null on 404.
  async function read(id: string) {
    const path = id.startsWith(EXTERNAL) ? `/external/${encodeURIComponent(id.slice(EXTERNAL.length))}` : `/${encodeURIComponent(id)}`;
    const r = await call("GET", path);
    if (r.status === 404) return null;
    if (!ok(r)) raise(r);
    return r.body;
  }

  // Where NFE.io sends the PDF or XML (it answers a redirect to the file); null when it does not say.
  async function document(id: string, what: "pdf" | "xml") {
    try {
      const r = await call("GET", `/${encodeURIComponent(id)}/${what}`, undefined, "manual");
      return r.status >= 300 && r.status < 400 && r.location ? new URL(r.location, base + "/").toString() : null;
    } catch {
      return null;
    }
  }

  return { call, read, document };
}

export const ok = (r: Res) => r.status >= 200 && r.status < 300;

export function raise(r: Res): never {
  const s = r.status;
  if (s === 401) throw fail("unauthorized", "NFE.io refused the API key (HTTP 401)");
  if (s === 403) throw fail("forbidden", `NFE.io: ${said(r)} (HTTP 403)`);
  if (s === 404) throw fail("not_found", `NFE.io: ${said(r)} (HTTP 404)`);
  if (s === 408) throw fail("timeout", "NFE.io answered 408 (request timeout)");
  if (s === 409) throw fail("conflict", `NFE.io: ${said(r)} (HTTP 409)`);
  if (s === 429) throw fail("rate_limited", "NFE.io answered 429 (too many requests); nothing was done");
  if (s >= 500) throw fail("upstream_unavailable", `NFE.io answered HTTP ${s}`);
  throw fail("invalid_input", `NFE.io: ${said(r)} (HTTP ${s})`);
}
export const message = said;

const FLOW: Record<string, Status> = {
  Issued: "authorized",
  IssueFailed: "rejected",
  Cancelled: "cancelled",
  WaitingSendCancel: "cancelling",
  CancelFailed: "authorized", // the cancellation failed: the invoice still stands
};
const STATUS: Record<string, Status> = { Issued: "authorized", Cancelled: "cancelled", Error: "rejected" };
const str = (v: unknown) => (v === undefined || v === null || v === "" || v === 0 ? null : String(v));

export function statusOf(inv: any): Status {
  return FLOW[inv?.flowStatus] ?? STATUS[inv?.status] ?? "processing";
}

// An NFE.io invoice as the fiscal/* output.
export function toInvoice(inv: any, docs: { pdfUrl?: string | null; xmlUrl?: string | null } = {}) {
  const status = statusOf(inv);
  const failed = inv?.flowStatus === "IssueFailed" || inv?.flowStatus === "CancelFailed";
  return {
    id: String(inv.id),
    kind: "nfse" as const,
    status,
    providerStatus: str(inv?.flowStatus ?? inv?.status),
    number: str(inv?.number),
    verificationCode: str(inv?.checkCode),
    accessKey: null,
    pdfUrl: docs.pdfUrl ?? null,
    xmlUrl: docs.xmlUrl ?? null,
    messages: failed && inv?.flowMessage ? [String(inv.flowMessage)] : [],
    externalId: str(inv?.externalId),
  };
}
