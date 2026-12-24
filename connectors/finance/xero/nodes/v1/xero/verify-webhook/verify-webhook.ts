// xero/verify-webhook@1: Checks the x-xero-signature of a webhook and answers its events.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = {
  events: { category: string; type: string; resourceId: string; resourceUrl: string; tenantId: string; at: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.xero?.webhookSecret;
  if (!secret) throw new Error("the xero connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(input.body).digest("base64"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "x-xero-signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  const events = (event?.events ?? []).map((x: any) => ({
    category: x.eventCategory ?? "", type: x.eventType ?? "", resourceId: String(x.resourceId), resourceUrl: x.resourceUrl ?? "", tenantId: x.tenantId ?? "", at: x.eventDateUtc ?? "",
  }));
  return { events };
}
