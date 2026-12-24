// linear/get-issue@1: Reads an issue by its id or its key.
import { gql, type Ctx, issueOf, issueId, FIELDS } from "../lib/client.ts";

type Input = { issueId: string };
type Output = {
  id: string;
  identifier: string;
  title: string;
  description: string;
  url: string;
  state: string;
  stateType: string;
  priority: number;
  assignee: string | null;
  team: string;
  project: string | null;
  labels: string[];
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { issue } = await gql(ctx, `query ($id: String!) { issue(id: $id) { ${FIELDS} } }`, { id: issueId(input.issueId) });
  return issueOf(issue);
}
