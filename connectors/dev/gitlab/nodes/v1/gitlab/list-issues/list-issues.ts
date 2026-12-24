// gitlab/list-issues@1: Lists a project's issues by state, label, assignee or words, the last changed first.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  project: string;
  state?: "opened" | "closed" | "all";
  labels?: string[];
  assignee?: string;
  search?: string;
  updatedAfter?: string;
  page?: number;
  limit?: number;
};
type Output = {
  issues: { iid: number; title: string; description: string; state: string; labels: string[]; assignees: string[]; author: string; dueDate: string | null; url: string; createdAt: string; updatedAt: string }[];
  nextPage: number | null;
};

const issueOf = (x: any) => ({
  iid: x.iid, title: x.title, description: x.description ?? "", state: x.state, labels: x.labels ?? [], assignees: (x.assignees ?? []).map((u: any) => u.username), author: x.author?.username ?? "",
  dueDate: x.due_date ?? null, url: x.web_url, createdAt: x.created_at, updatedAt: x.updated_at,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", `/api/v4/projects/${encodeURIComponent(input.project)}/issues`, {
    query: {
      state: input.state ?? "opened", labels: input.labels?.join(","), assignee_username: input.assignee, search: input.search, updated_after: input.updatedAfter, order_by: "updated_at",
      page: input.page ?? 1, per_page: input.limit ?? 20,
    },
  });
  return { issues: data.map(issueOf), nextPage: Number(headers.get("x-next-page")) || null };
}
