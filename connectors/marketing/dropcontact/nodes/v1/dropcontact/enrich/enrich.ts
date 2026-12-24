// dropcontact/enrich@1: Asks Dropcontact to enrich up to 250 people. The answer comes later: read it with
// get-enrichment. It spends credits.
// Dropcontact takes no idempotency key, so a step that has started before does nothing and answers maybe_requested.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  contacts: { email?: string; firstName?: string; lastName?: string; fullName?: string; company?: string; website?: string; linkedin?: string; phone?: string; ref?: string }[];
  siren?: boolean;
  language?: "en" | "fr";
};
type Output = { status: "requested" | "maybe_requested"; requestId?: string; creditsLeft?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_requested" };
  const data = input.contacts.map((c) => ({
    email: c.email, first_name: c.firstName, last_name: c.lastName, full_name: c.fullName, company: c.company, website: c.website,
    linkedin: c.linkedin, phone: c.phone, custom_fields: c.ref === undefined ? undefined : { ref: c.ref },
  }));
  const { data: said } = await call(ctx, "POST", "/v1/enrich/all", { json: { data, siren: input.siren, language: input.language }, write: true });
  return { status: "requested", requestId: said.request_id, creditsLeft: said.credits_left };
}
