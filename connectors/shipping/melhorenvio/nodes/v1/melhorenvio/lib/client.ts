// The one place the melhorenvio nodes talk HTTP to Melhor Envio (API v2, Bearer token, and the User-Agent
// "App (email)" Melhor Envio requires). `call` never throws for an outside failure: it says whether Melhor Envio
// answered, refused, was busy, never got the request, or may have acted; `raise` turns that into the contract's codes.
// Never put the token in an error message.

export type Conn = { token?: string; userAgent?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; attempt?: number; stepStarts?: number | null; connections?: { melhorenvio?: Conn } };

export type Res =
  | { kind: "ok"; status: number; body: any }
  | { kind: "refused"; status: number; body: any } // a 4xx other than 429: Melhor Envio answered and did nothing
  | { kind: "busy"; retryAfter: string } // 429
  | { kind: "not_sent"; error: string } // the request never left (DNS, connection refused)
  | { kind: "lost"; timeout: boolean; error: string }; // may have acted: timeout, reset, 5xx, unreadable body

const TIMEOUT_MS = 15_000;
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function melhorEnvio(ctx: Ctx) {
  const conn = ctx.connections?.melhorenvio;
  if (!conn?.token) throw new Error("the melhorenvio connection has no token field");
  if (!conn.userAgent) throw new Error('the melhorenvio connection has no userAgent field ("App name (contact email)")');
  const base = (conn.apiBase ?? "https://melhorenvio.com.br").replace(/\/+$/, "");
  const headers = {
    authorization: `Bearer ${conn.token}`,
    accept: "application/json",
    "content-type": "application/json",
    "user-agent": conn.userAgent,
  };

  async function call(method: string, path: string, body?: unknown): Promise<Res> {
    let r: Response;
    let text: string;
    try {
      r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
      text = await r.text();
    } catch (e: any) {
      if (NEVER_LEFT.has(e?.code)) return { kind: "not_sent", error: String(e.code) };
      return { kind: "lost", timeout: e?.name === "TimeoutError", error: e?.name === "TimeoutError" ? "timeout" : String(e?.code ?? e?.name) };
    }
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      if (r.ok) return { kind: "lost", timeout: false, error: "unreadable body" };
    }
    if (r.ok) return { kind: "ok", status: r.status, body: data };
    if (r.status === 429) return { kind: "busy", retryAfter: r.headers.get("retry-after") ?? "?" };
    if (r.status < 500) return { kind: "refused", status: r.status, body: data };
    return { kind: "lost", timeout: false, error: `HTTP ${r.status}${said(data) ? `: ${said(data)}` : ""}` };
  }

  return { call };
}

// Melhor Envio says {message, errors: {field: [..]}} or {error}.
export function said(body: any): string {
  const fields = body?.errors && typeof body.errors === "object"
    ? Object.entries(body.errors).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(" ") : String(v)}`).join("; ")
    : "";
  return [typeof body?.error === "string" ? body.error : body?.message, fields].filter(Boolean).join(": ");
}

// A failed Res as the contract's error. `refusal` is the code for a 4xx that is no auth problem.
export function raise(r: Res, refusal = "invalid_input", note = ""): never {
  if (r.kind === "busy") throw fail("rate_limited", `Melhor Envio answered 429 (retry after ${r.retryAfter} s)${note}`);
  if (r.kind === "not_sent") throw fail("upstream_unavailable", `Melhor Envio could not be reached (${r.error}); nothing was sent${note}`);
  if (r.kind === "lost") throw fail(r.timeout ? "timeout" : "upstream_unavailable", `Melhor Envio did not answer (${r.error})${note}`);
  if (r.kind === "ok") throw fail("upstream_unavailable", `Melhor Envio answered without the expected fields${note}`);
  const text = said(r.body) || `HTTP ${r.status}`;
  if (r.status === 401) throw fail("unauthorized", `${text}${note}`);
  if (r.status === 403) throw fail("forbidden", `${text}${note}`);
  if (r.status === 404) throw fail("not_found", `${text}${note}`);
  throw fail(refusal, `${text}${note}`);
}

// A decimal amount ("23.48", 23.48, "23,48") in integer cents, half up; undefined when it is not one.
export function toCents(v: unknown): number | undefined {
  const s = typeof v === "number" ? v.toFixed(3) : typeof v === "string" ? v.trim().replace(",", ".") : "";
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return undefined;
  const frac = (m[3] ?? "").padEnd(3, "0");
  const cents = Number(m[2]) * 100 + Number(frac.slice(0, 2)) + (Number(frac[2]) >= 5 ? 1 : 0);
  return m[1] ? -cents : cents;
}

// Cents as the decimal reais Melhor Envio takes (an exact two-decimal number).
export const reais = (cents: number) => Math.round(cents) / 100;

export const cep = (v: unknown) => (typeof v === "string" ? v.replace(/\D/g, "") : "");

export function checkCep(name: string, v: unknown): string {
  const c = cep(v);
  if (c.length !== 8) throw fail("invalid_input", `${name} must be a CEP of 8 digits`);
  return c;
}

export type Box = { weightGrams: number; heightCm: number; widthCm: number; lengthCm: number };

export function checkBox(name: string, b: Box) {
  if (!Number.isInteger(b?.weightGrams) || b.weightGrams <= 0) throw fail("invalid_input", `${name}.weightGrams must be a positive integer`);
  for (const k of ["heightCm", "widthCm", "lengthCm"] as const)
    if (typeof b[k] !== "number" || !(b[k] > 0)) throw fail("invalid_input", `${name}.${k} must be positive`);
}

// A box in Melhor Envio's units: centimetres and kilograms.
export const meBox = (b: Box) => ({ height: b.heightCm, width: b.widthCm, length: b.lengthCm, weight: b.weightGrams / 1000 });
