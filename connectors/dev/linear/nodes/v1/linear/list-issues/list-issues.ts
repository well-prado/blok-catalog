// linear/list-issues@1: Lists issues by team, state, assignee, label, words or when they changed, the last changed
// first.
import { gql, fail, type Ctx, issueOf, FIELDS } from "../lib/client.ts";

type Input = {
  team?: string;
  stateTypes?: ("triage" | "backlog" | "unstarted" | "started" | "completed" | "canceled" | "duplicate")[];
  assigneeEmail?: string;
  label?: string;
  text?: string;
  updatedAfter?: string;
  limit?: number;
  cursor?: string;
};
type Output = {
  issues: { id: string; identifier: string; title: string; description: string; url: string; state: string; stateType: string; priority: number; assignee: string | null; team: string; project: string | null; labels: string[]; dueDate: string | null; createdAt: string; updatedAt: string }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.updatedAfter && Number.isNaN(Date.parse(input.updatedAfter))) throw fail("invalid_input", "updatedAfter is not an ISO 8601 time");
  const filter = {
    team: input.team && { key: { eq: input.team } }, state: input.stateTypes && { type: { in: input.stateTypes } }, assignee: input.assigneeEmail && { email: { eqIgnoreCase: input.assigneeEmail } },
    labels: input.label && { some: { name: { eqIgnoreCase: input.label } } }, updatedAt: input.updatedAfter && { gt: input.updatedAfter },
    or: input.text && [{ title: { containsIgnoreCase: input.text } }, { description: { containsIgnoreCase: input.text } }],
  };
  const query = `query ($filter: IssueFilter, $first: Int, $after: String) {
    issues(filter: $filter, first: $first, after: $after, orderBy: updatedAt) { nodes { ${FIELDS} } pageInfo { hasNextPage endCursor } }
  }`;
  const { issues } = await gql(ctx, query, { filter, first: input.limit ?? 50, after: input.cursor });
  return { issues: issues.nodes.map(issueOf), cursor: issues.pageInfo.hasNextPage ? issues.pageInfo.endCursor : null };
}
