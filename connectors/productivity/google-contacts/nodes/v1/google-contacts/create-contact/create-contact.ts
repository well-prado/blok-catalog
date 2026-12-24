// google-contacts/create-contact@1: Creates a contact.
// the Google People API takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, FIELDS, personOf } from "../lib/client.ts";

type Input = {
  firstName?: string;
  lastName?: string;
  emails?: string[];
  phones?: string[];
  company?: string;
  jobTitle?: string;
};
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/v1/people:createContact", { query: { personFields: FIELDS }, json: personOf(input), write: true });
  return { status: "created", id: data.resourceName };
}
