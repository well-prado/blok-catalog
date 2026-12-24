// jira/search-issues@1: Finds issues with JQL, one page at a time.
import { call, fail, type Ctx, issueOf, FIELDS } from "../lib/client.ts";

type Input = { jql: string; fields?: string[]; limit?: number; pageToken?: string };
type Output = {
  issues: { id: string; key: string; summary: string; description: string; status: string; statusCategory: string; type: string; priority: string | null; assignee: { accountId: string; name: string } | null; reporter: { accountId: string; name: string } | null; labels: string[]; createdAt: string; updatedAt: string; dueDate: string | null; fields: unknown }[];
  nextPageToken: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.jql.trim()) throw fail("invalid_input", "jql is empty");
  const { data } = await call(ctx, "POST", "/rest/api/3/search/jql", {
    json: { jql: input.jql, fields: input.fields ?? FIELDS.split(","), maxResults: input.limit ?? 50, nextPageToken: input.pageToken },
  });
  return { issues: (data.issues ?? []).map(issueOf), nextPageToken: data.nextPageToken ?? null };
}
