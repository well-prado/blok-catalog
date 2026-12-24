// The one place the correios nodes talk HTTP to the Correios CWS API (api.correios.com.br). Every call needs a
// token, made from the posting card (POST /token/v1/autentica/cartaopostagem, Basic user:accessCode, body
// {numero}). The token is kept in memory until shortly before it expires, per user and card, and made again once
// when Correios answers 401. Never put the access code or the token in an error message.

export type Conn = { user?: string; accessCode?: string; postingCard?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; attempt?: number; stepStarts?: number | null; connections?: { correios?: Conn } };
export type Answer = { status: number; body: any; retryAfter?: string | null };
type Token = { token: string; until: number; contract?: string; dr?: number };

const TIMEOUT_MS = 15_000;
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);
const HOUR = 3_600_000;
const tokens = new Map<string, Token>(); // shared by concurrent requests: each entry is replaced whole, never mutated
const making = new Map<string, Promise<Token>>(); // one token request at a time per key; the others wait for it

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// Correios says {msgs: [..]} (or {mensagem}, or {causa}).
export function said(body: any, status: number): string {
  const msgs = Array.isArray(body?.msgs) ? body.msgs.join("; ") : "";
  return msgs || body?.mensagem || body?.causa || `HTTP ${status}`;
}

export function correios(ctx: Ctx) {
  const conn = ctx.connections?.correios;
  if (!conn?.user || !conn.accessCode || !conn.postingCard) throw new Error("the correios connection needs user, accessCode and postingCard fields");
  const base = (conn.apiBase ?? "https://api.correios.com.br").replace(/\/+$/, "");
  const key = `${base}|${conn.user}|${conn.postingCard}`;
  const basic = `Basic ${btoa(`${conn.user}:${conn.accessCode}`)}`;

  async function send(method: string, path: string, auth: string, body?: unknown): Promise<Answer> {
    let res: Response;
    let text: string;
    try {
      res = await fetch(base + path, {
        method,
        headers: { authorization: auth, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Correios did not answer in ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `Correios could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${NEVER_LEFT.has(e?.code) ? "; nothing was sent" : ""}`);
    }
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {}
    return { status: res.status, body: data, retryAfter: res.headers.get("retry-after") };
  }

  // The kept token, unless it expired or is `stale` (one Correios just refused); else a new one, made once for all callers.
  async function token(stale?: string): Promise<Token> {
    const kept = tokens.get(key);
    if (kept && kept.until > Date.now() && kept.token !== stale) return kept;
    const pending = making.get(key);
    if (pending) return pending;
    const made = make().finally(() => making.delete(key));
    making.set(key, made);
    return made;
  }

  async function make(): Promise<Token> {
    const res = await send("POST", "/token/v1/autentica/cartaopostagem", basic, { numero: conn!.postingCard });
    if (res.status >= 300 || typeof res.body?.token !== "string") throw statusError(res, "the token");
    const expires = Date.parse(String(res.body.expiraEm ?? ""));
    const made: Token = {
      token: res.body.token,
      until: Number.isFinite(expires) ? Math.min(expires - 5 * 60_000, Date.now() + 23 * HOUR) : Date.now() + HOUR,
      contract: res.body.cartaoPostagem?.contrato ? String(res.body.cartaoPostagem.contrato) : undefined,
      dr: typeof res.body.cartaoPostagem?.dr === "number" ? res.body.cartaoPostagem.dr : undefined,
    };
    tokens.set(key, made);
    return made;
  }

  // A GET with the token. A 401 drops the kept token and tries once more with a new one. Any status comes back.
  async function get(path: string): Promise<Answer & { token: Token }> {
    let t = await token();
    let res = await send("GET", path, `Bearer ${t.token}`);
    if (res.status === 401) {
      t = await token(t.token);
      res = await send("GET", path, `Bearer ${t.token}`);
    }
    return { ...res, token: t };
  }

  return { get, token };
}

// An answer that is not a success as the contract's code.
export function statusError(res: Answer, what: string): Error {
  const text = said(res.body, res.status);
  const s = res.status;
  if (s === 429) return fail("rate_limited", `${text} (retry after ${res.retryAfter ?? "?"} s)`);
  if (s === 401) return fail("unauthorized", `Correios refused the credentials for ${what}: ${text}`);
  if (s === 403) return fail("forbidden", text);
  if (s === 404) return fail("not_found", text);
  if (s >= 200 && s < 300) return fail("upstream_unavailable", `Correios answered without ${what}`);
  if (s < 500) return fail("invalid_input", text);
  return fail("upstream_unavailable", text);
}

// A Brazilian amount ("1.234,56", "25,6", 25.6) in integer cents, half up; undefined when it is not one.
export function brlToCents(v: unknown): number | undefined {
  let s = typeof v === "number" ? v.toFixed(3) : typeof v === "string" ? v.trim() : "";
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return undefined;
  const frac = (m[2] ?? "").padEnd(3, "0");
  return Number(m[1]) * 100 + Number(frac.slice(0, 2)) + (Number(frac[2]) >= 5 ? 1 : 0);
}
