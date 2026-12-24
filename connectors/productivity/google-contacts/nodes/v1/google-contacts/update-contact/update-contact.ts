// google-contacts/update-contact@1: Google wants the contact's current etag with the change, so it reads the
// contact first.
import { call, fail, type Ctx, FIELDS, contactOf, personOf } from "../lib/client.ts";

type Input = {
  contactId: string;
  firstName?: string;
  lastName?: string;
  emails?: string[];
  phones?: string[];
  company?: string;
  jobTitle?: string;
};
type Output = {
  id: string;
  name: string;
  emails: string[];
  phones: string[];
  company: string | null;
  jobTitle: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { contactId, ...fields } = input;
  const person = personOf(fields);
  if (!Object.keys(person).length) throw fail("invalid_input", "give at least one field to change");
  const path = `/v1/people/${encodeURIComponent(contactId.replace(/^people\//, ""))}`;
  const { data: now } = await call(ctx, "GET", path, { query: { personFields: FIELDS } });
  const { data } = await call(ctx, "PATCH", `${path}:updateContact`, {
    query: { updatePersonFields: Object.keys(person).join(","), personFields: FIELDS },
    json: { etag: now.etag, ...person },
  });
  return contactOf(data);
}
