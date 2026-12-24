// gitlab/update-issue@1: Closes or opens an issue, or changes its text, labels, people or date. Only what is given
// changes.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  project: string;
  iid: number;
  state?: "close" | "reopen";
  title?: string;
  description?: string;
  addLabels?: string[];
  removeLabels?: string[];
  assigneeIds?: number[];
  dueDate?: string;
};
type Output = {
  iid: number;
  title: string;
  description: string;
  state: string;
  labels: string[];
  assignees: string[];
  author: string;
  dueDate: string | null;
  url: string;
  createdAt: string;
  updatedAt: string;
};

const issueOf = (x: any) => ({
  iid: x.iid, title: x.title, description: x.description ?? "", state: x.state, labels: x.labels ?? [], assignees: (x.assignees ?? []).map((u: any) => u.username), author: x.author?.username ?? "",
  dueDate: x.due_date ?? null, url: x.web_url, createdAt: x.created_at, updatedAt: x.updated_at,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const changes = {
    state_event: input.state, title: input.title, description: input.description, add_labels: input.addLabels?.join(","), remove_labels: input.removeLabels?.join(","),
    assignee_ids: input.assigneeIds, due_date: input.dueDate,
  };
  if (Object.values(changes).every((x) => x === undefined)) throw fail("invalid_input", "nothing to change was given");
  const { data } = await call(ctx, "PUT", `/api/v4/projects/${encodeURIComponent(input.project)}/issues/${input.iid}`, { json: changes });
  return issueOf(data);
}
