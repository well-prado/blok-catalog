// pagarme/verify-webhook@1 (implements payment/verify-webhook@1). Pagar.me v5 signs no webhook (its docs describe no
// signature header), so a webhook is trusted in two ways, both on by default:
// 1. credentials: when the connection has webhookUser and webhookPassword (set as the webhook's Basic auth user and
//    password in Pagar.me's dashboard), headers.authorization must carry exactly them (constant-time compare), else
//    invalid_signature;
// 2. confirm (default true): the charge or order the event names is read again from Pagar.me with the secret key, and
//    the answer is built from that read, never from the payload: a forged event can name only a real charge, and then
//    only shows its true state.
// With confirm false the credentials are required, and the payload's own data is answered (confirmed: false).
import { type Ctx, fail, pagarme, sameSecret, toCharge } from "../lib/client.ts";

type Input = { headers: Record<string, unknown>; rawBody: string | Record<string, unknown>; confirm?: boolean };

// A header by name, whatever its case; a repeated header (an array) counts only when it has one value.
function header(headers: Record<string, unknown> | null | undefined, name: string): string | null {
  for (const [k, v] of Object.entries(headers ?? {})) {
    if (k.toLowerCase() !== name) continue;
    if (typeof v === "string") return v;
    if (Array.isArray(v) && v.length === 1 && typeof v[0] === "string") return v[0];
    return null;
  }
  return null;
}

const entry = (c: ReturnType<typeof toCharge>) => ({
  id: c.id,
  orderId: c.orderId,
  status: c.status,
  providerStatus: c.providerStatus,
  method: c.method,
  amountCents: c.amountCents,
  paidCents: c.paidCents,
  refundedCents: c.refundedCents,
});

function credentialsMatch(header: string | null | undefined, user: string, password: string) {
  const m = /^Basic\s+(\S+)\s*$/i.exec(header ?? "");
  const given = m ? Buffer.from(m[1]!, "base64").toString("utf8") : "";
  return sameSecret(given, `${user}:${password}`);
}

export default async function execute(input: Input, ctx: Ctx) {
  const conn = ctx.connections?.pagarme;
  const confirm = input.confirm ?? true;
  const hasCredentials = !!(conn?.webhookUser && conn?.webhookPassword);
  if (!hasCredentials && !confirm)
    throw fail("unauthorized", "nothing to verify with: set webhookUser and webhookPassword on the pagarme connection, or leave confirm on");
  if (hasCredentials && !credentialsMatch(header(input.headers, "authorization"), conn!.webhookUser!, conn!.webhookPassword!))
    throw fail("invalid_signature", "the webhook's Authorization header does not carry the configured credentials");

  let hook: any = input.rawBody; // no signature covers the bytes, so the parsed body (${request.body}) serves as well
  if (typeof hook === "string") {
    try {
      hook = JSON.parse(hook);
    } catch {
      throw fail("invalid_input", "rawBody is not JSON");
    }
  }
  const event = typeof hook?.type === "string" ? hook.type : null;
  const dataId = typeof hook?.data?.id === "string" ? hook.data.id : null;
  if (!event || !dataId) throw fail("invalid_input", "rawBody is not a Pagar.me webhook: it needs type and data.id");
  const kind = event.split(".")[0];
  const hookId = typeof hook.id === "string" ? hook.id : null;
  const base = { valid: true as const, event: { id: hookId, type: event }, hookId };

  if (!confirm) {
    const charges = kind === "charge" ? [hook.data] : kind === "order" && Array.isArray(hook.data.charges) ? hook.data.charges : [];
    return { ...base, confirmed: false, payments: charges.filter((c: any) => typeof c?.id === "string").map((c: any) => entry(toCharge(c, kind === "order" ? dataId : null))) };
  }
  if (kind !== "charge" && kind !== "order") {
    if (!hasCredentials) throw fail("unauthorized", `a ${event} event names no charge or order to read again, and no webhook credentials are set`);
    return { ...base, confirmed: false, payments: [] };
  }
  if (!/^[\w-]+$/.test(dataId)) throw fail("invalid_input", "data.id is not a Pagar.me id");
  const api = pagarme(ctx);
  if (kind === "charge") return { ...base, confirmed: true, payments: [entry(toCharge(await api.call("GET", `/charges/${dataId}`)))] };
  const order = await api.call("GET", `/orders/${dataId}`);
  const charges = Array.isArray(order?.charges) ? order.charges : [];
  return { ...base, confirmed: true, payments: charges.map((c: any) => entry(toCharge(c, order.id))) };
}
