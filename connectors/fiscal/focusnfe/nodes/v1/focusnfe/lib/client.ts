// The one place the focusnfe nodes talk HTTP to Focus NFe (API v2). Auth is HTTP Basic with the token as the user and
// an empty password. A note is named by the caller's `ref`, which is also Focus's idempotency key: a ref sent again is
// refused (422), never issued twice. Never put the token or the Authorization header in an error message.
import { createHash } from "node:crypto";

export type Conn = {
  token?: string;
  sandbox?: boolean | string;
  apiBase?: string;
  cnpj?: string;
  inscricaoMunicipal?: string;
  codigoMunicipio?: string;
};
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { focusnfe?: Conn } };
export type Kind = "nfse" | "nfe";
export type Res = { status: number; body: any };
export type Status = "processing" | "authorized" | "rejected" | "cancelling" | "cancelled" | "maybe_sent";

const TIMEOUT_MS = 10_000;
const PROD = "https://api.focusnfe.com.br";
const HOMOLOG = "https://homologacao.focusnfe.com.br";

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

const yes = (v: unknown) => v === true || v === "true" || v === "1";
export const baseUrl = (c: Conn) => (c.apiBase ?? (yes(c.sandbox) ? HOMOLOG : PROD)).replace(/\/+$/, "");

// The note's ref: the input's, else one derived from the step key (the same on every retry and replay of the step).
export function refFor(ref: string | undefined, stepKey: string | null | undefined): string {
  if (ref) return ref;
  if (!stepKey) throw fail("invalid_input", "give ref: outside a run there is no step key to name the note by");
  return `blok-${createHash("sha256").update(stepKey).digest("hex").slice(0, 40)}`;
}

// Centavos as the exact decimal Focus takes (4990 -> 49.9), built from digits, never by float division.
export const decimal = (cents: number) => Number(`${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")}`);

// Focus's words for what went wrong: mensagem, then each of erros as "codigo: mensagem".
export function messages(body: any): string[] {
  const errs = Array.isArray(body?.erros) ? body.erros : [];
  return errs.map((e: any) => [e?.codigo, e?.mensagem].filter(Boolean).join(": ")).filter(Boolean);
}
const said = (r: Res) => [r.body?.mensagem, ...messages(r.body)].filter(Boolean).join(" | ") || `HTTP ${r.status}`;

export function focus(ctx: Ctx) {
  const conn = ctx.connections?.focusnfe;
  if (!conn?.token) throw fail("unauthorized", "the focusnfe connection has no token field");
  const base = baseUrl(conn);
  const auth = `Basic ${btoa(`${conn.token}:`)}`;

  async function call(method: string, path: string, body?: unknown): Promise<Res> {
    let r: Response;
    let text: string;
    try {
      r = await fetch(base + path, {
        method,
        headers: { authorization: auth, "content-type": "application/json", "user-agent": "blok-catalog-focusnfe" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await r.text();
    } catch (e: any) {
      // Never the error's own message: only its name or code.
      if (e?.name === "TimeoutError") throw fail("timeout", `Focus NFe did not answer in ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `Focus NFe could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
    }
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      if (r.ok) throw fail("upstream_unavailable", `Focus NFe answered HTTP ${r.status} with a body that is not JSON`);
    }
    return { status: r.status, body: parsed };
  }

  return { base, call };
}

// A failed answer as a contract error. 422 means different things per node; each node handles it before calling this.
export function raise(r: Res): never {
  const s = r.status;
  if (s === 401) throw fail("unauthorized", `Focus NFe refused the token (HTTP 401)`);
  if (s === 403) throw fail("forbidden", `Focus NFe: ${said(r)} (HTTP 403)`);
  if (s === 404) throw fail("not_found", `Focus NFe: ${said(r)} (HTTP 404)`);
  if (s === 409) throw fail("conflict", `Focus NFe: ${said(r)} (HTTP 409)`);
  if (s === 429) throw fail("rate_limited", "Focus NFe answered 429 (too many requests); nothing was done");
  if (s >= 500) throw fail("upstream_unavailable", `Focus NFe answered HTTP ${s}`);
  throw fail("invalid_input", `Focus NFe: ${said(r)} (HTTP ${s})`);
}

const STATUS: Record<string, Status> = {
  processando_autorizacao: "processing",
  autorizado: "authorized",
  erro_autorizacao: "rejected",
  denegado: "rejected",
  cancelado: "cancelled",
  substituido: "cancelled",
};
const abs = (base: string, path: unknown) => (typeof path === "string" && path ? (/^https?:\/\//.test(path) ? path : base + path) : null);
const str = (v: unknown) => (v === undefined || v === null || v === "" ? null : String(v));

// A Focus note as the fiscal/* output.
export function toInvoice(kind: Kind, ref: string, n: any, base: string) {
  const providerStatus = str(n?.status);
  return {
    id: ref,
    kind,
    status: STATUS[providerStatus ?? ""] ?? ("processing" as Status),
    providerStatus,
    number: str(n?.numero),
    verificationCode: kind === "nfse" ? str(n?.codigo_verificacao) : null,
    accessKey: kind === "nfe" && n?.chave_nfe ? String(n.chave_nfe).replace(/\D/g, "") : null,
    pdfUrl: kind === "nfse" ? abs(base, n?.url_danfse) : abs(base, n?.caminho_danfe),
    xmlUrl: abs(base, n?.caminho_xml_nota_fiscal),
    messages: [...(n?.mensagem_sefaz && providerStatus !== "autorizado" ? [String(n.mensagem_sefaz)] : []), ...messages(n)],
  };
}

const path = (kind: Kind, ref: string) => `/v2/${kind}/${encodeURIComponent(ref)}`;

// The note by ref, or null when Focus has none (404).
export async function read(api: ReturnType<typeof focus>, kind: Kind, ref: string) {
  const r = await api.call("GET", path(kind, ref));
  if (r.status === 404) return null;
  if (r.status < 200 || r.status >= 300) raise(r);
  return toInvoice(kind, ref, r.body, api.base);
}

// Issues a note once per ref. A step that has started before reads the note first and answers it when Focus has it;
// a ref Focus already has (422) is answered by reading it too. Anything else Focus refused is the caller's input.
export async function issue(ctx: Ctx, kind: Kind, ref: string, body: unknown) {
  const api = focus(ctx);
  if ((ctx.stepStarts ?? 1) > 1) {
    const known = await read(api, kind, ref);
    if (known) return known;
  }
  const r = await api.call("POST", `/v2/${kind}?ref=${encodeURIComponent(ref)}`, body);
  if (r.status >= 200 && r.status < 300) return toInvoice(kind, ref, r.body, api.base);
  if (r.status === 422) {
    const known = await read(api, kind, ref);
    if (known) return known;
  }
  raise(r);
}

export async function cancelNote(ctx: Ctx, kind: Kind, ref: string, reason: string) {
  if (reason.length < 15 || reason.length > 255) throw fail("invalid_input", "the justificativa must have 15 to 255 characters");
  const api = focus(ctx);
  const done = (n: any) => ({ id: ref, status: "cancelled" as const, providerStatus: "cancelado", xmlUrl: abs(api.base, n?.caminho_xml_cancelamento), messages: [] as string[] });
  if ((ctx.stepStarts ?? 1) > 1) {
    const r = await api.call("GET", path(kind, ref));
    if (r.status >= 200 && r.status < 300 && r.body?.status === "cancelado") return done(r.body);
  }
  const r = await api.call("DELETE", path(kind, ref), { justificativa: reason });
  if (r.status >= 200 && r.status < 300) {
    if (r.body?.status === "cancelado") return done(r.body);
    throw fail("provider_rejected", `Focus NFe could not cancel it: ${said(r)}`);
  }
  if (r.status === 400 || r.status === 422) {
    // Not cancellable now: already cancelled (a retried step), or not authorized.
    const now = await api.call("GET", path(kind, ref));
    if (now.status >= 200 && now.status < 300) {
      if (now.body?.status === "cancelado") return done(now.body);
      if (now.body?.status !== "autorizado") throw fail("conflict", `only an authorized note can be cancelled; it is ${now.body?.status}`);
    }
  }
  raise(r);
}
