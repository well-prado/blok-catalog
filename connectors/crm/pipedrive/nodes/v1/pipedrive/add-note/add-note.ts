// pipedrive/add-note@1: Writes a note. Notes are still in Pipedrive's API v1.
// Pipedrive takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, defined, fail, type Ctx } from "../lib/pipedrive.ts";

type Input = {
  content: string;
  dealId?: number;
  personId?: number;
  orgId?: number;
  leadId?: string;
  pinned?: boolean;
};
type Output = { status: "created" | "maybe_created"; noteId?: number };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const pin = (has: unknown) => (input.pinned && has !== undefined ? 1 : undefined);
  if ([input.dealId, input.personId, input.orgId, input.leadId].every((x) => x === undefined)) throw fail("invalid_input", "give dealId, personId, orgId or leadId");
  const body = defined({
    content: input.content, deal_id: input.dealId, person_id: input.personId, org_id: input.orgId, lead_id: input.leadId,
    pinned_to_deal_flag: pin(input.dealId), pinned_to_person_flag: pin(input.personId), pinned_to_organization_flag: pin(input.orgId),
  });
  const note = await call(ctx, "POST", "/api/v1/notes", ERRORS, { body });
  return { status: "created", noteId: note.id };
}
