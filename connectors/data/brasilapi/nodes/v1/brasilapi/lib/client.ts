// The one place the brasilapi nodes talk HTTP to BrasilAPI (https://brasilapi.com.br/docs). Every call is a GET of
// public data: no key, no effect, so any failure to get an answer is upstream_unavailable (nothing was done, retrying
// is safe). The brasilapi connection is optional: it only carries apiBase (a mirror, or the fake in tests).

export type Ctx = { connections?: { brasilapi?: { apiBase?: string } | null } | null };

export const DEFAULT_BASE = "https://brasilapi.com.br";
const TIMEOUT_MS = 15_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// The service's own words: BrasilAPI answers errors as {message, type, name?}.
const said = (body: any, status: number) =>
  typeof body?.message === "string" && body.message ? body.message : `BrasilAPI answered HTTP ${status}`;

export async function get(ctx: Ctx, path: string): Promise<any> {
  const base = (ctx.connections?.brasilapi?.apiBase || DEFAULT_BASE).replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(base + path, {
      headers: { accept: "application/json", "user-agent": "blok-catalog-brasilapi" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    const why = e?.name === "TimeoutError" ? `no answer in ${TIMEOUT_MS / 1000} s` : String(e?.code ?? e?.name ?? "network error");
    throw fail("upstream_unavailable", `BrasilAPI did not answer (${why})`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  if (res.ok) {
    if (body === null) throw fail("upstream_unavailable", `BrasilAPI answered HTTP ${res.status} without JSON`);
    return body;
  }
  if (res.status === 400 || res.status === 422) throw fail("invalid_input", said(body, res.status));
  if (res.status === 404) throw fail("not_found", said(body, res.status));
  if (res.status === 429) {
    const after = res.headers.get("retry-after");
    throw fail("rate_limited", `${said(body, res.status)}${after ? ` (retry after ${after} s)` : ""}`);
  }
  throw fail("upstream_unavailable", said(body, res.status));
}

// ---- local checks, before any request

export function cleanCep(cep: string): string {
  const m = /^\s*(\d{5})-?(\d{3})\s*$/.exec(String(cep ?? ""));
  if (!m) throw fail("invalid_input", "cep must have 8 digits (12345678 or 12345-678)");
  return m[1]! + m[2]!;
}

// A CNPJ's two check digits (módulo 11, weights 5..2,9..2 then 6..2,9..2). Since July 2026 the first 12 characters may
// be letters too (the alphanumeric CNPJ): each counts as its char code minus 48, so a digit keeps its value.
function cnpjDigit(base: string): number {
  let weight = base.length - 7;
  let sum = 0;
  for (const ch of base) {
    sum += (ch.charCodeAt(0) - 48) * weight--;
    if (weight < 2) weight = 9;
  }
  const r = sum % 11;
  return r < 2 ? 0 : 11 - r;
}

const CNPJ_FORMAT = "cnpj must have 14 characters (12345678000195, 12.345.678/0001-95, or the alphanumeric 12.ABC.345/01DE-35)";

export function cleanCnpj(cnpj: string): string {
  const raw = String(cnpj ?? "").trim().toUpperCase();
  if (!/^[0-9A-Z./-]+$/.test(raw)) throw fail("invalid_input", CNPJ_FORMAT);
  const c = raw.replace(/[./-]/g, "");
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c)) throw fail("invalid_input", CNPJ_FORMAT);
  if (/^(\d)\1{13}$/.test(c)) throw fail("invalid_input", "cnpj is not valid: all digits are the same");
  const first = cnpjDigit(c.slice(0, 12));
  const second = cnpjDigit(c.slice(0, 12) + first);
  if (c.slice(12) !== `${first}${second}`) throw fail("invalid_input", "cnpj is not valid: its check digits do not match");
  return c;
}

export const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
