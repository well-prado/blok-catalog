// The one place the efi nodes talk HTTP to Efí's Pix API. Every request, the token one included, goes with the
// account's client certificate (mTLS) when the base is https: Bun's fetch `tls: {cert, key}`. The OAuth2
// client_credentials token is kept per worker until a minute before it expires (module state, safe to share: one entry
// per base and client id). Money moves as cents; Efí's "valor" strings are converted exactly, never through a float.
// A message never carries a credential, a token, the certificate or a body sent.
import { createHash, timingSafeEqual } from "node:crypto";

export type Conn = {
  clientId?: string;
  clientSecret?: string;
  certificatePem?: string;
  privateKeyPem?: string;
  pixKey?: string;
  sandbox?: boolean | string;
  apiBase?: string;
  webhookHmac?: string;
};
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { efi?: Conn } };
export type Answer = { status: number; body: any };

const TIMEOUT_MS = 10_000;
const tokens = new Map<string, { token: string; until: number }>();

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// 4990 -> "49.90"; only a non-negative integer.
export function toValor(cents: number) {
  if (!Number.isSafeInteger(cents) || cents < 0) throw fail("invalid_input", "an amount must be a whole number of cents");
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

// "49.90" (or "49.9", "49") -> 4990, by its digits. Anything else is an answer Efí does not give.
export function toCents(valor: unknown) {
  const m = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(String(valor ?? ""));
  if (!m) throw fail("upstream_unavailable", "Efí answered an amount that is not a decimal of reais");
  return Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
}

// A Pix txid (26 to 35 of [a-zA-Z0-9]) or devolução id (1 to 35) from the step key: the same on every start.
export const idFromStep = (stepKey: string) => createHash("sha256").update(stepKey).digest("hex").slice(0, 35);
export const randomId = () => crypto.randomUUID().replaceAll("-", "");

function said(body: any, status: number) {
  const parts = [body?.nome, body?.mensagem ?? body?.detail ?? body?.title].filter((x) => typeof x === "string" && x);
  return (parts.join(": ") || `HTTP ${status}`).slice(0, 500);
}

// A non-2xx answer as the contract's code.
export function raise(a: Answer): never {
  const s = a.status;
  if (s === 401) throw fail("unauthorized", "Efí refused the credentials or the access token (HTTP 401)");
  if (s === 403) throw fail("forbidden", `Efí refused the request (HTTP 403: the application lacks the scope): ${said(a.body, s)}`);
  if (s === 404) throw fail("not_found", said(a.body, s));
  if (s === 409) throw fail("conflict", said(a.body, s));
  if (s === 429) throw fail("rate_limited", "Efí answered 429 (too many requests)");
  if (s >= 500) throw fail("upstream_unavailable", `Efí answered HTTP ${s}`);
  throw fail("invalid_input", said(a.body, s));
}

export function efi(ctx: Ctx) {
  const conn = ctx.connections?.efi;
  if (!conn?.clientId || !conn?.clientSecret) throw fail("unauthorized", "the efi connection has no clientId or clientSecret field");
  const sandbox = conn.sandbox === true || conn.sandbox === "true";
  const base = (conn.apiBase ?? (sandbox ? "https://pix-h.api.efipay.com.br" : "https://pix.api.efipay.com.br")).replace(/\/+$/, "");
  const mtls = base.startsWith("https:");
  if (mtls && (!conn.certificatePem || !conn.privateKeyPem))
    throw fail("unauthorized", "the efi connection has no certificatePem or privateKeyPem field: Efí's Pix API requires the account's certificate (mTLS)");
  const tls = mtls ? { cert: conn.certificatePem, key: conn.privateKeyPem } : undefined;
  const cacheKey = `${base}|${conn.clientId}|${createHash("sha256").update(conn.clientSecret).digest("hex")}`;
  const { clientId, clientSecret } = conn;

  async function send(method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<Answer> {
    let res: Response;
    let text: string;
    try {
      const init: RequestInit & { tls?: unknown } = { method, headers: { accept: "application/json", "user-agent": "blok-catalog-efi", ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) };
      if (body !== undefined) {
        init.body = JSON.stringify(body);
        (init.headers as Record<string, string>)["content-type"] = "application/json";
      }
      if (tls) init.tls = tls;
      res = await fetch(base + path, init);
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Efí did not answer within ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `Efí could not be reached or dropped the connection (${String(e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "error")})`);
    }
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {}
    if (res.ok && (!parsed || typeof parsed !== "object")) throw fail("upstream_unavailable", `Efí answered HTTP ${res.status} without a JSON body`);
    return { status: res.status, body: parsed };
  }

  async function token(fresh: boolean) {
    const kept = tokens.get(cacheKey);
    if (!fresh && kept && kept.until > Date.now()) return kept.token;
    const basic = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
    const a = await send("POST", "/oauth/token", { authorization: basic }, { grant_type: "client_credentials" });
    if (a.status === 400 || a.status === 401 || a.status === 403) throw fail("unauthorized", `Efí refused the client credentials (HTTP ${a.status})`);
    if (a.status < 200 || a.status >= 300) raise(a);
    if (typeof a.body?.access_token !== "string") throw fail("upstream_unavailable", "Efí answered a token request without access_token");
    const seconds = Number(a.body.expires_in) > 0 ? Number(a.body.expires_in) : 3600;
    tokens.set(cacheKey, { token: a.body.access_token, until: Date.now() + Math.max(seconds - 60, 1) * 1000 });
    return a.body.access_token as string;
  }

  // One API call with the bearer token; a 401 on a kept token gets one new token and one more try.
  async function call(method: string, path: string, body?: unknown): Promise<Answer> {
    const kept = tokens.has(cacheKey);
    let a = await send(method, path, { authorization: `Bearer ${await token(false)}` }, body);
    if (a.status === 401 && kept) a = await send(method, path, { authorization: `Bearer ${await token(true)}` }, body);
    return a;
  }

  // The same, raising every answer that is not 2xx.
  async function ok(method: string, path: string, body?: unknown) {
    const a = await call(method, path, body);
    if (a.status < 200 || a.status >= 300) raise(a);
    return a.body;
  }

  return { call, ok, pixKey: conn.pixKey };
}

// Refunds that count against what was paid: every devolução not NAO_REALIZADO (EM_PROCESSAMENTO included, so a refund
// in flight is never asked for twice).
export const refunded = (pix: any) =>
  (Array.isArray(pix?.devolucoes) ? pix.devolucoes : []).filter((d: any) => d?.status !== "NAO_REALIZADO").reduce((n: number, d: any) => n + toCents(d.valor), 0);

const COB_STATUS: Record<string, string> = { ATIVA: "pending", CONCLUIDA: "paid", REMOVIDA_PELO_USUARIO_RECEBEDOR: "canceled", REMOVIDA_PELO_PSP: "canceled" };

// A cob as every efi node answers it (payment/charge@1 and payment/get@1 shape).
export function toCharge(cob: any, qr?: any) {
  const pixes = Array.isArray(cob?.pix) ? cob.pix : [];
  const paidCents = pixes.reduce((n: number, p: any) => n + toCents(p.valor), 0);
  const refundedCents = pixes.reduce((n: number, p: any) => n + refunded(p), 0);
  let status = COB_STATUS[String(cob?.status)] ?? "pending";
  if (status === "paid" && refundedCents > 0) status = refundedCents >= paidCents ? "refunded" : "partially_refunded";
  const created = Date.parse(cob?.calendario?.criacao ?? "");
  const seconds = Number(cob?.calendario?.expiracao);
  return {
    id: String(cob.txid),
    status,
    provider: "efi" as const,
    providerStatus: String(cob?.status ?? ""),
    method: "pix" as const,
    amountCents: toCents(cob?.valor?.original),
    paidCents,
    refundedCents,
    currency: "BRL",
    endToEndId: typeof pixes[0]?.endToEndId === "string" ? pixes[0].endToEndId : null,
    pix: {
      copyPaste: typeof qr?.qrcode === "string" ? qr.qrcode : typeof cob?.pixCopiaECola === "string" ? cob.pixCopiaECola : null,
      qrCode: typeof qr?.imagemQrcode === "string" ? qr.imagemQrcode : null,
      expiresAt: Number.isFinite(created) && seconds > 0 ? new Date(created + seconds * 1000).toISOString() : null,
      location: typeof cob?.loc?.location === "string" ? cob.loc.location : typeof cob?.location === "string" ? cob.location : null,
      viewUrl: typeof qr?.linkVisualizacao === "string" ? qr.linkVisualizacao : null,
    },
  };
}

const digest = (s: string) => createHash("sha256").update(s).digest();
export const sameSecret = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));
