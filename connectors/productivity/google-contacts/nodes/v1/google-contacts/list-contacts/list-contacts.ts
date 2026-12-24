// google-contacts/list-contacts@1: Lists the account's contacts, the last changed first.
import { call, type Ctx, FIELDS, contactOf } from "../lib/client.ts";

type Input = { limit?: number; pageToken?: string };
type Output = {
  contacts: { id: string; name: string; emails: string[]; phones: string[]; company: string | null; jobTitle: string | null }[];
  nextPageToken: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v1/people/me/connections", {
    query: { personFields: FIELDS, pageSize: input.limit ?? 100, pageToken: input.pageToken, sortOrder: "LAST_MODIFIED_DESCENDING" },
  });
  return { contacts: (data.connections ?? []).map(contactOf), nextPageToken: data.nextPageToken || null };
}
