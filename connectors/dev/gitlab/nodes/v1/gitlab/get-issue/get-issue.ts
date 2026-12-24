// gitlab/get-issue@1: Reads an issue.
import { call, type Ctx } from "../lib/client.ts";

type Input = { project: string; iid: number };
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
  const { data } = await call(ctx, "GET", `/api/v4/projects/${encodeURIComponent(input.project)}/issues/${input.iid}`);
  return issueOf(data);
}
