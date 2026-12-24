// The unleashed nodes' one call to Unleashed: the credential from the step's `unleashed` connection, a timeout,
// and its refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
import { createHmac } from "node:crypto";

export type Conn = { apiId?: string; apiKey?: string; client?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { unleashed?: Conn } };
export type Send = {
  query?: Record<string, unknown>; // undefined values are left out
  json?: unknown;
  form?: Record<string, unknown>;
  body?: BodyInit;
  headers?: Record<string, string>;
  write?: boolean; // the service takes no idempotency key: a lost answer may hide a write that happened
};
export type Answer = { status: number; headers: Headers; bytes: Uint8Array; data: any };

const TIMEOUT_MS = 30_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function connection(ctx: Ctx): Conn {
  const conn = ctx.connections?.unleashed;
  if (!conn?.apiId) throw new Error("the unleashed connection has no apiId field");
  if (!conn?.apiKey) throw new Error("the unleashed connection has no apiKey field");
  return conn;
}

// A refused request's HTTP status as the catalog's common code.
const refusedCode = (status: number) =>
  status === 400 || status === 413 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 402 ? "provider_rejected"
  : status === 403 ? "forbidden"
  : status === 404 || status === 410 ? "not_found"
  : status === 409 || status === 412 ? "conflict"
  : status === 429 ? "rate_limited"
  : status >= 500 || status === 408 ? "upstream_unavailable"
  : "provider_rejected";

const pairs = (o: Record<string, unknown> = {}) =>
  new URLSearchParams(Object.entries(o).flatMap(([k, v]) => (v === undefined || v === null ? [] : [[k, String(v)]])));

const parse = (bytes: Uint8Array): any => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null; // not JSON: a file, an empty answer, or a proxy's HTML page
  }
};

// "/Date(1564963200000)/", which is UTC, as ISO 8601.
export const date = (x: unknown) => {
  const ms = /Date\((-?\d+)/.exec(String(x ?? ""))?.[1];
  return ms ? new Date(Number(ms)).toISOString() : null;
};
export const orderOf = (x: any) => ({
  orderId: x.Guid, number: x.OrderNumber, orderStatus: x.OrderStatus, orderedAt: date(x.OrderDate), requiredAt: date(x.RequiredDate), completedAt: date(x.CompletedDate), customerCode: x.Customer?.CustomerCode ?? null,
  customerName: x.Customer?.CustomerName ?? null, warehouseCode: x.Warehouse?.WarehouseCode ?? null, currency: x.Currency?.CurrencyCode ?? null, subtotal: x.SubTotal ?? null, tax: x.TaxTotal ?? null, total: x.Total ?? null,
});
export const stockOf = (x: any) => ({
  productId: x.ProductGuid, productCode: x.ProductCode, product: x.ProductDescription ?? "", warehouseCode: x.WarehouseCode ?? null, onHand: x.QtyOnHand ?? 0, allocated: x.AllocatedQty ?? 0, available: x.AvailableQty ?? 0,
  onPurchase: x.OnPurchase ?? 0, averageCost: x.AvgCost ?? null,
});

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? "https://api.unleashedsoftware.com").replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { "content-type": "application/json", "api-auth-id": conn.apiId!, "client-type": conn.client ?? "blok/catalog", accept: "application/json" };
  let body = send.body;
  if (send.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(send.json);
  } else if (send.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = pairs(send.form).toString();
  }
  headers["api-auth-signature"] = createHmac("sha256", conn.apiKey!).update(query).digest("base64"); // of the query string alone
  const maybe = send.write ? "; the write may have happened" : "";
  for (let tries = 1; ; tries++) {
    let res: Response;
    let bytes: Uint8Array;
    try {
      res = await fetch(`${base}${path}${query ? `?${query}` : ""}`, {
        method,
        headers: { ...headers, ...send.headers },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch (e: any) {
      // Never the error's own message: it can carry the URL.
      throw fail("upstream_unavailable", `Unleashed did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
    }
    // A 429 did nothing, so one short wait is safe even for a write that may not be sent twice.
    const wait = Number(res.headers.get("retry-after") ?? NaN);
    if (res.status === 429 && tries === 1 && wait <= 5) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const data = parse(bytes);
    const code = res.ok ? null : refusedCode(res.status);
    if (!code) return { status: res.status, headers: res.headers, bytes, data };
    let said = String((data?.Description ?? data?.Message ?? data?.message) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.apiKey]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
