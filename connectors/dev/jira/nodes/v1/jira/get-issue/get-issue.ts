// jira/get-issue@1: Reads an issue.
import { call, type Ctx, issueOf, issuePath, FIELDS } from "../lib/client.ts";

type Input = { issueKey: string; fields?: string[] };
type Output = {
  issue: { id: string; key: string; summary: string; description: string; status: string; statusCategory: string; type: string; priority: string | null; assignee: { accountId: string; name: string } | null; reporter: { accountId: string; name: string } | null; labels: string[]; createdAt: string; updatedAt: string; dueDate: string | null; fields: unknown };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", issuePath(input.issueKey), { query: { fields: input.fields?.join(",") ?? FIELDS } });
  return { issue: issueOf(data) };
}
