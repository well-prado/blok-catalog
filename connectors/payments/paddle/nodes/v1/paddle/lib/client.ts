// The one place the paddle nodes talk HTTP to Paddle Billing. Paddle takes no idempotency key, so the nodes that write
// read before they send again (each says how). Every failure becomes one of the contract's codes, in Paddle's words
// (error.code, detail and the fields it names). Never put the key or a request body in an error message.

export type Conn = { apiKey?: string; webhookSecret?: string; sandbox?: boolean | string; apiBase?: string; timeoutMs?: number | string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { paddle?: Conn } };

const LIVE = "https://api.paddle.com";
const SANDBOX = "https://sandbox-api.paddle.com";
const TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export function baseUrl(conn: Conn) {
  if (conn.apiBase) return conn.apiBase.replace(/\/+$/, "");
  return conn.sandbox === true || conn.sandbox === "true" || conn.sandbox === "1" ? SANDBOX : LIVE;
}

// A Paddle API call; answers the JSON body of a 2xx, else throws the contract's code.
export async function call(ctx: Ctx, method: "GET" | "POST", path: string, body?: unknown): Promise<any> {
  const conn = ctx.connections?.paddle;
  if (!conn?.apiKey) throw fail("unauthorized", "the paddle connection has no apiKey field");
  const t = Number(conn.timeoutMs);
  const timeoutMs = Number.isFinite(t) && t > 0 ? t : TIMEOUT_MS;
  let res: Response;
  let text: string;
  try {
    res = await fetch(baseUrl(conn) + path, {
      method,
      headers: { authorization: `Bearer ${conn.apiKey}`, "content-type": "application/json", accept: "application/json", "paddle-version": "1" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Paddle did not answer within ${timeoutMs} ms`);
    throw fail("upstream_unavailable", `Paddle could not be reached or dropped the connection (${String(e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name)})`);
  }
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {}
  if (res.ok) {
    if (parsed && typeof parsed === "object") return parsed;
    throw fail("upstream_unavailable", `Paddle answered HTTP ${res.status} without a readable body`);
  }
  const e = parsed?.error ?? {};
  const fields = Array.isArray(e.errors) ? e.errors.map((x: any) => `${x?.field}: ${x?.message}`).join("; ") : "";
  const said = [`Paddle answered HTTP ${res.status}`, typeof e.code === "string" ? e.code : "", typeof e.detail === "string" ? e.detail : "", fields].filter(Boolean).join(": ");
  // Seen on the sandbox: a wrong key is a 403 with one of these codes, the status of a key without the permission.
  const badKey = res.status === 403 && /^(authentication_|invalid_token$)/.test(String(e.code));
  if (res.status === 401 || badKey) throw fail("unauthorized", `Paddle refused the API key (HTTP ${res.status}${typeof e.code === "string" ? ` ${e.code}` : ""})`);
  if (res.status === 403) throw fail("forbidden", said);
  if (res.status === 404) throw fail("not_found", said);
  if (res.status === 409) throw fail("conflict", said);
  if (res.status === 429) throw fail("rate_limited", said);
  if (res.status >= 500) throw fail("upstream_unavailable", said);
  // A 400 about a subscription's state (subscription_update_when_canceled, subscription_locked_*) is a conflict.
  if (typeof e.code === "string" && e.code.startsWith("subscription_")) throw fail("conflict", said);
  throw fail("invalid_input", said);
}

const str = (v: unknown) => (typeof v === "string" ? v : null);

// A subscription as the nodes answer it.
export function toSubscription(s: any) {
  if (typeof s?.id !== "string" || typeof s?.status !== "string") throw fail("upstream_unavailable", "Paddle answered a subscription without an id or status");
  const period = s.current_billing_period;
  const change = s.scheduled_change;
  return {
    id: s.id,
    status: s.status,
    customerId: str(s.customer_id),
    currency: str(s.currency_code),
    nextBilledAt: str(s.next_billed_at),
    canceledAt: str(s.canceled_at),
    currentPeriod: typeof period?.starts_at === "string" && typeof period?.ends_at === "string" ? { startsAt: period.starts_at, endsAt: period.ends_at } : null,
    scheduledChange:
      typeof change?.action === "string" && typeof change?.effective_at === "string"
        ? { action: change.action, effectiveAt: change.effective_at, resumeAt: str(change.resume_at) }
        : null,
    items: (Array.isArray(s.items) ? s.items : [])
      .filter((i: any) => typeof i?.price?.id === "string")
      .map((i: any) => ({ priceId: i.price.id, quantity: Number.isInteger(i.quantity) ? i.quantity : 1, status: str(i.status) })),
  };
}

// A whole number of minor units from Paddle's string totals ("2500"); null for anything else.
export function cents(v: unknown): number | null {
  if (typeof v !== "string" || !/^\d{1,15}$/.test(v)) return null;
  return Number(v);
}
