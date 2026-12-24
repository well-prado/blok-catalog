// affinity/create-note@1: Writes a note about people, organizations or opportunities.
// Affinity takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  content: string;
  html?: boolean;
  personIds?: number[];
  organizationIds?: number[];
  opportunityIds?: number[];
};
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if (!input.personIds?.length && !input.organizationIds?.length && !input.opportunityIds?.length) throw fail("invalid_input", "say who the note is about: personIds, organizationIds or opportunityIds");
  const { data } = await call(ctx, "POST", "/notes", {
    json: { content: input.content, type: input.html ? 2 : undefined, person_ids: input.personIds, organization_ids: input.organizationIds, opportunity_ids: input.opportunityIds }, write: true,
  });
  return { status: "created", id: String(data.id) };
}
