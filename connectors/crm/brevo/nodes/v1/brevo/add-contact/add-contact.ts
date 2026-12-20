// brevo/add-contact@1: creates a contact, or updates the existing one (updateEnabled, the default), and adds it to
// lists (POST /v3/contacts): 201 created, 204 updated. Keyed by the e-mail, an update twice leaves the same contact.
import { type Ctx, EMAIL, connection, fail, post } from "../lib/brevo.ts";

type Input = {
  email: string;
  attributes?: Record<string, unknown>;
  listIds?: number[];
  updateEnabled?: boolean;
  emailBlacklisted?: boolean;
  smsBlacklisted?: boolean;
  extId?: string;
};
type Output = { status: "created" | "updated"; id: number | null };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  connection(ctx);
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) throw fail("invalid_input", `"${input.email}" is not an e-mail address`);
  const body = Object.fromEntries(
    Object.entries({
      email,
      attributes: input.attributes,
      listIds: input.listIds,
      updateEnabled: input.updateEnabled ?? true,
      emailBlacklisted: input.emailBlacklisted,
      smsBlacklisted: input.smsBlacklisted,
      ext_id: input.extId,
    }).filter(([, v]) => v !== undefined),
  );
  const r = await post(ctx, "/v3/contacts", body, ERRORS);
  if (r.status === 201) return { status: "created", id: typeof r.body?.id === "number" ? r.body.id : null };
  return { status: "updated", id: typeof r.body?.id === "number" ? r.body.id : null };
}
