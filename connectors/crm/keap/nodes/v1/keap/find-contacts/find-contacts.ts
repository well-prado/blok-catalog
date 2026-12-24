// keap/find-contacts@1: Finds contacts by address or name, a page at a time.
import { call, fail, type Ctx, contactOf } from "../lib/client.ts";

type Input = { email?: string; firstName?: string; lastName?: string; limit?: number; cursor?: string };
type Output = {
  contacts: { id: string; email: string | null; firstName: string; lastName: string; phone: string | null; tagIds: string[] }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const values = [input.email, input.firstName, input.lastName];
  if (values.some((x) => x && /[;,=]/.test(x))) throw fail("invalid_input", "a value has a character of Keap's filter: ; , or =");
  const names = ["email", "given_name", "family_name"];
  const filter = names.flatMap((name, k) => (values[k] ? [`${name}==${values[k]}`] : [])).join(";");
  const { data } = await call(ctx, "GET", "/contacts", {
    query: { filter: filter || undefined, page_size: input.limit ?? 50, page_token: input.cursor, fields: "id,given_name,family_name,email_addresses,phone_numbers,tag_ids" },
  });
  return { contacts: (data.contacts ?? []).map(contactOf), cursor: data.next_page_token || null };
}
