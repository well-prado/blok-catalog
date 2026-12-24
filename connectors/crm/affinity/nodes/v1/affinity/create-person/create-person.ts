// affinity/create-person@1: Adds a person; an e-mail somebody already has is invalid_input.
// Affinity takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, personOf } from "../lib/client.ts";

type Input = { firstName: string; lastName: string; emails?: string[]; organizationIds?: number[] };
type Output = {
  status: "created" | "maybe_created";
  person?: { id: string; firstName: string | null; lastName: string | null; email: string | null; emails: string[] };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/persons", {
    json: { first_name: input.firstName, last_name: input.lastName, emails: input.emails ?? [], organization_ids: input.organizationIds }, write: true,
  });
  return { status: "created", person: personOf(data) };
}
