// jira/update-issue@1: Changes an issue's fields. Only what is given changes; the status moves with
// transition-issue.
import { call, fail, type Ctx, issuePath, toAdf } from "../lib/client.ts";

type Input = {
  issueKey: string;
  summary?: string;
  description?: string;
  priority?: string;
  labels?: string[];
  assigneeAccountId?: string | null;
  dueDate?: string | null;
  fields?: Record<string, unknown>;
};
type Output = { updated: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const fields = {
    ...input.fields, summary: input.summary, description: input.description === undefined ? undefined : toAdf(input.description), labels: input.labels,
    priority: input.priority === undefined ? undefined : { name: input.priority }, duedate: input.dueDate,
    assignee: input.assigneeAccountId === undefined ? undefined : input.assigneeAccountId === null ? null : { accountId: input.assigneeAccountId },
  };
  if (Object.values(fields).every((v) => v === undefined)) throw fail("invalid_input", "nothing to change was given");
  await call(ctx, "PUT", issuePath(input.issueKey), { json: { fields } });
  return { updated: true };
}
