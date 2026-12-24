// quickbooks/verify-webhook@1: Checks the intuit-signature of a webhook and answers what changed. Reads both of
// Intuit's formats: the old one and CloudEvents.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { changes: { entity: string; entityId: string; action: string; realmId: string; at: string }[] };

// CloudEvents says qbo.invoice.updated.v1 where the old format says Invoice and Update.
const ACTIONS: Record<string, string> = { created: "create", updated: "update", deleted: "delete", merged: "merge", emailed: "email", voided: "void" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.quickbooks?.webhookSecret;
  if (!secret) throw new Error("the quickbooks connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(input.body).digest("base64"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "intuit-signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  const changes = Array.isArray(event)
    ? event.map((x: any) => {
        const [, entity = "", action = ""] = String(x.type).split(".");
        return { entity, entityId: String(x.intuitentityid), action: ACTIONS[action] ?? action, realmId: String(x.intuitaccountid), at: x.time ?? "" };
      })
    : (event?.eventNotifications ?? []).flatMap((n: any) =>
        (n.dataChangeEvent?.entities ?? []).map((x: any) => ({
          entity: String(x.name).toLowerCase(), entityId: String(x.id), action: ACTIONS[String(x.operation).toLowerCase()] ?? String(x.operation).toLowerCase(), realmId: String(n.realmId), at: x.lastUpdated ?? "",
        })),
      );
  return { changes };
}
