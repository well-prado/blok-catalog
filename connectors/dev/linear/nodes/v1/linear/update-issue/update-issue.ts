// linear/update-issue@1: Moves an issue to another state, gives it to someone, or changes its text. Only what is
// given changes.
import { gql, fail, type Ctx, issueOf, issueId, FIELDS } from "../lib/client.ts";

type Input = {
  issueId: string;
  title?: string;
  description?: string;
  stateId?: string;
  assigneeId?: string;
  priority?: number;
  projectId?: string;
  addLabelIds?: string[];
  removeLabelIds?: string[];
  dueDate?: string;
};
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
  const { issueId: target, addLabelIds, removeLabelIds, ...fields } = input;
  const changes = { ...fields, addedLabelIds: addLabelIds, removedLabelIds: removeLabelIds };
  if (Object.values(changes).every((x) => x === undefined)) throw fail("invalid_input", "nothing to change was given");
  const query = `mutation ($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success issue { ${FIELDS} } } }`;
  const { issueUpdate } = await gql(ctx, query, { id: issueId(target), input: changes });
  if (!issueUpdate?.success) throw fail("provider_rejected", "Linear did not change the issue");
  return issueOf(issueUpdate.issue);
}
