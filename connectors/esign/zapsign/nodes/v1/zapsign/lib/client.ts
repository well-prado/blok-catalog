// The zapsign nodes' one call to the ZapSign API v1: the API token as a bearer token from the step's `zapsign`
// connection, a timeout, and ZapSign's error answers mapped to the catalog's common codes. No message carries the token.
export type ZapsignCtx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { zapsign?: { apiToken?: string; apiBase?: string } };
};

// Tests lower the timeout; nothing else changes it.
export const limits = { timeoutMs: 15_000 };
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export type Status = "draft" | "sent" | "signed" | "declined" | "canceled" | "expired";
export const STATUS: Record<string, Status> = { pending: "sent", signed: "signed", refused: "declined" };

export function token(ctx: ZapsignCtx): string {
  const t = ctx.connections?.zapsign?.apiToken;
  if (!t) throw new Error("the zapsign connection has no apiToken field");
  return t;
}

// ZapSign answers an error as {detail}, {message} or {error}, or a field's list of problems ({"signers": ["..."]}).
function words(body: any, status: number): string {
  if (typeof body === "string" && body) return body.slice(0, 300);
  for (const k of ["detail", "message", "error"]) if (typeof body?.[k] === "string") return body[k];
  if (body && typeof body === "object") {
    const [field, v] = Object.entries(body)[0] ?? [];
    if (field) return `${field}: ${Array.isArray(v) ? v.join("; ") : JSON.stringify(v)}`.slice(0, 300);
  }
  return `HTTP ${status}`;
}

export async function zapsign(ctx: ZapsignCtx, method: string, path: string, send: { body?: unknown; maybe?: string } = {}): Promise<any> {
  const apiToken = token(ctx);
  const base = (ctx.connections?.zapsign?.apiBase ?? "https://api.zapsign.com.br").replace(/\/+$/, "");
  const maybe = send.maybe ?? "";
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${apiToken}`, accept: "application/json", ...(send.body === undefined ? {} : { "content-type": "application/json" }) },
      body: send.body === undefined ? undefined : JSON.stringify(send.body),
      signal: AbortSignal.timeout(limits.timeoutMs),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `ZapSign did not answer in ${limits.timeoutMs / 1000} s${maybe}`);
    if (NEVER_LEFT.has(e?.code)) throw fail("upstream_unavailable", `ZapSign could not be reached (${e.code}); nothing was sent`);
    throw fail("upstream_unavailable", `ZapSign did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  let body: any = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  if (res.ok) return body;
  const said = words(body, res.status).replaceAll(apiToken, "***");
  const s = res.status;
  if (s === 401) throw fail("unauthorized", said);
  if (s === 402) throw fail("quota_exceeded", said);
  if (s === 403) throw fail("forbidden", said);
  if (s === 404) throw fail("not_found", said);
  if (s === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (s >= 400 && s < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said} (HTTP ${s})${maybe}`);
}

export type SignerOut = { name: string; email: string; status: string; signUrl?: string };
export const signersOf = (doc: any): SignerOut[] =>
  (doc?.signers ?? []).map((s: any) => ({
    name: String(s.name ?? ""),
    email: String(s.email ?? ""),
    status: String(s.status ?? ""),
    ...(typeof s.sign_url === "string" ? { signUrl: s.sign_url } : {}),
  }));
