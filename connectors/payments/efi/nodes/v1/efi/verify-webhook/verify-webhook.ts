// efi/verify-webhook@1 (implements payment/verify-webhook@1). Efí calls the registered webhook URL over mTLS with its
// own client certificate: that check belongs to the server in front of the app (see the README), not to a node. The
// node checks what Efí documents for the URL itself: the `hmac` query parameter registered with it (?hmac=<secret>&ignorar=)
// must equal the connection's webhookHmac (constant-time compare), else invalid_signature. payment/verify-webhook@1
// passes only headers and rawBody, and the hmac comes in the query string, so the node takes it as the optional `hmac`
// input (${request.query.hmac}) or, when that is absent, from an `x-efi-hmac` header a proxy in front forwards. With
// confirm (default true) each Pix the callback names is read again (GET /v2/pix/:e2eId) and answered from that read,
// never from the payload.
import { type Ctx, efi, fail, refunded, sameSecret, toCents } from "../lib/client.ts";

type Input = { headers: Record<string, unknown>; rawBody: string | Record<string, unknown>; hmac?: string | null; confirm?: boolean };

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

function entry(p: any) {
  const amount = toCents(p?.valor);
  const back = refunded(p);
  return {
    id: typeof p?.txid === "string" ? p.txid : null,
    endToEndId: String(p?.endToEndId),
    status: back <= 0 ? "paid" : back >= amount ? "refunded" : "partially_refunded",
    method: "pix" as const,
    amountCents: amount,
    paidCents: amount,
    refundedCents: back,
    paidAt: typeof p?.horario === "string" ? p.horario : null,
  };
}

export default async function execute(input: Input, ctx: Ctx) {
  const secret = ctx.connections?.efi?.webhookHmac;
  if (!secret) throw fail("unauthorized", "the efi connection has no webhookHmac field: the hmac registered with the webhook URL");
  const given = input.hmac ?? header(input.headers, "x-efi-hmac");
  if (!given || !sameSecret(given, secret)) throw fail("invalid_signature", "the webhook's hmac does not match");

  let body: any = input.rawBody; // no signature covers the bytes, so the parsed body (${request.body}) serves as well
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      throw fail("invalid_input", "rawBody is not JSON");
    }
  }
  if (body && typeof body === "object" && !("pix" in body) && typeof body.evento === "string")
    return { valid: true as const, confirmed: false, event: { type: body.evento }, payments: [] }; // Efí's registration test: {"evento": "teste_webhook"}
  if (!Array.isArray(body?.pix) || body.pix.some((p: any) => !/^[a-zA-Z0-9]{1,35}$/.test(String(p?.endToEndId ?? ""))))
    throw fail("invalid_input", "rawBody is not an Efí Pix callback: it needs pix[] with endToEndId");
  if (input.confirm === false) {
    try {
      return { valid: true as const, confirmed: false, event: { type: "pix" }, payments: body.pix.map(entry) };
    } catch {
      throw fail("invalid_input", "the payload carries an amount that is not a decimal of reais");
    }
  }

  const api = efi(ctx);
  const payments = [];
  for (const p of body.pix) payments.push(entry(await api.ok("GET", `/v2/pix/${p.endToEndId}`)));
  return { valid: true as const, confirmed: true, event: { type: "pix" }, payments };
}
