// The clicksign nodes' one call to the Clicksign API v3 (JSON:API): the access token in the Authorization header (no
// "Bearer", as Clicksign documents it), a timeout, and Clicksign's error answers mapped to the catalog's common codes.
// No message carries the token.
export type ClicksignCtx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { clicksign?: { accessToken?: string; webhookSecret?: string; apiBase?: string } };
};

// Tests lower the timeout; nothing else changes it.
export const limits = { timeoutMs: 15_000 };
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);
const JSON_API = "application/vnd.api+json";

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export type Status = "draft" | "sent" | "signed" | "declined" | "canceled" | "expired";
// Clicksign's envelope statuses. A refusal (with block_after_refusal) or a deadline ends the envelope as canceled:
// Clicksign does not tell them apart on the envelope.
export const STATUS: Record<string, Status> = { draft: "draft", running: "sent", closed: "signed", canceled: "canceled" };

export function token(ctx: ClicksignCtx): string {
  const t = ctx.connections?.clicksign?.accessToken;
  if (!t) throw new Error("the clicksign connection has no accessToken field");
  return t;
}

export async function clicksign(ctx: ClicksignCtx, method: string, path: string, send: { body?: unknown; maybe?: string } = {}): Promise<any> {
  const accessToken = token(ctx);
  const base = (ctx.connections?.clicksign?.apiBase ?? "https://app.clicksign.com").replace(/\/+$/, "");
  const maybe = send.maybe ?? "";
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: accessToken, accept: JSON_API, ...(send.body === undefined ? {} : { "content-type": JSON_API }) },
      body: send.body === undefined ? undefined : JSON.stringify(send.body),
      signal: AbortSignal.timeout(limits.timeoutMs),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Clicksign did not answer in ${limits.timeoutMs / 1000} s${maybe}`);
    if (NEVER_LEFT.has(e?.code)) throw fail("upstream_unavailable", `Clicksign could not be reached (${e.code}); nothing was sent`);
    throw fail("upstream_unavailable", `Clicksign did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  if (res.ok) return body;
  const e = body?.errors?.[0];
  const where = e?.source?.pointer ? ` (${e.source.pointer})` : "";
  const said = `${String(e?.detail ?? e?.title ?? `HTTP ${res.status}`)}${where}`.replaceAll(accessToken, "***");
  const s = res.status;
  if (s === 401) throw fail("unauthorized", said);
  if (s === 402) throw fail("quota_exceeded", said);
  if (s === 403) throw fail("forbidden", said);
  if (s === 404) throw fail("not_found", said);
  if (s === 409) throw fail("conflict", said);
  if (s === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (s >= 400 && s < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said} (HTTP ${s})${maybe}`);
}

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};
export const mimeOf = (filename: string) => TYPES[filename.split(".").pop()?.toLowerCase() ?? ""] ?? "application/pdf";
