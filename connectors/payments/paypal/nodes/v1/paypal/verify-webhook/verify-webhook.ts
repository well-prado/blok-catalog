// paypal/verify-webhook@1: PayPal signs webhooks with a certificate only PayPal's own endpoint checks, so this asks it
// (POST /v1/notifications/verify-webhook-signature). The PAYPAL-* headers are read from `headers` (any case). The event
// goes into the request exactly as it arrived (rawBody spliced in, never re-serialized). The transmission time is
// checked against toleranceSeconds first, so an old delivery replayed is refused without asking. Changes nothing.
import { type Ctx, call, fail } from "../lib/client.ts";

type Input = { headers: Record<string, unknown>; rawBody: string; webhookId?: string; toleranceSeconds?: number };

const DECLARED = new Set(["invalid_input", "unauthorized", "forbidden", "rate_limited", "upstream_unavailable", "timeout"]);
const bad = (why: string) => fail("invalid_signature", `the PayPal webhook does not verify: ${why}`);

// One header by name, whatever case the caller's map uses; the first value when it is a list.
function header(headers: Record<string, unknown>, name: string): string | null {
  for (const [k, v] of Object.entries(headers ?? {})) {
    if (k.toLowerCase() !== name) continue;
    const s = Array.isArray(v) ? v[0] : v;
    return typeof s === "string" && s.length > 0 ? s : null;
  }
  return null;
}

export default async function execute(input: Input, ctx: Ctx) {
  const webhookId = input.webhookId ?? ctx.connections?.paypal?.webhookId;
  if (!webhookId) throw fail("unauthorized", "give webhookId, or put it in the paypal connection");
  const h = input.headers && typeof input.headers === "object" && !Array.isArray(input.headers) ? input.headers : {};
  const transmissionId = header(h, "paypal-transmission-id");
  const transmissionTime = header(h, "paypal-transmission-time");
  const transmissionSig = header(h, "paypal-transmission-sig");
  const certUrl = header(h, "paypal-cert-url");
  const authAlgo = header(h, "paypal-auth-algo");
  if (!transmissionId || !transmissionTime || !transmissionSig || !certUrl || !authAlgo) throw bad("a PAYPAL-* header is missing");
  let event: any;
  try {
    event = JSON.parse(input.rawBody);
  } catch {
    throw fail("invalid_input", "the webhook body is not JSON");
  }
  if (!event || typeof event !== "object" || Array.isArray(event)) throw fail("invalid_input", "the webhook body is not a JSON object");
  const sent = Date.parse(transmissionTime);
  if (!Number.isFinite(sent)) throw bad("PAYPAL-TRANSMISSION-TIME is not a date");
  if (Math.abs(Date.now() - sent) > (input.toleranceSeconds ?? 300) * 1000) throw bad("the transmission time is outside the tolerance");

  const head = JSON.stringify({
    auth_algo: authAlgo,
    cert_url: certUrl,
    transmission_id: transmissionId,
    transmission_sig: transmissionSig,
    transmission_time: transmissionTime,
    webhook_id: webhookId,
  });
  const rawBody = `${head.slice(0, -1)},"webhook_event":${input.rawBody}}`;
  let r: any;
  try {
    r = await call(ctx, "/v1/notifications/verify-webhook-signature", { rawBody, what: "verify webhook signature" });
  } catch (e: any) {
    if (!DECLARED.has(e?.code)) throw fail("invalid_input", e.message); // a 404/409/422 here is a request PayPal could not use
    throw e;
  }
  if (r.verification_status !== "SUCCESS") throw bad(`PayPal answered ${String(r.verification_status ?? "no verification_status")}`);
  return {
    valid: true as const,
    event,
    eventId: typeof event.id === "string" ? event.id : null,
    type: typeof event.event_type === "string" ? event.event_type : null,
    resourceId: typeof event.resource?.id === "string" ? event.resource.id : null,
    createdAt: typeof event.create_time === "string" ? event.create_time : null,
  };
}
