// google-contacts/search-contacts@1: Google asks for an empty search first, which loads its cache; without it new
// contacts can be missing.
import { call, type Ctx, FIELDS, contactOf } from "../lib/client.ts";

type Input = { query: string; limit?: number };
type Output = {
  contacts: { id: string; name: string; emails: string[]; phones: string[]; company: string | null; jobTitle: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "GET", "/v1/people:searchContacts", { query: { query: "", readMask: FIELDS } });
  const { data } = await call(ctx, "GET", "/v1/people:searchContacts", { query: { query: input.query, readMask: FIELDS, pageSize: input.limit ?? 10 } });
  return { contacts: (data.results ?? []).map((r: any) => contactOf(r.person)) };
}
