// gitlab/list-merge-requests@1: Lists a project's merge requests, the last changed first.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  project: string;
  state?: "opened" | "closed" | "merged" | "all";
  targetBranch?: string;
  author?: string;
  updatedAfter?: string;
  page?: number;
  limit?: number;
};
type Output = {
  mergeRequests: { iid: number; title: string; state: string; draft: boolean; sourceBranch: string; targetBranch: string; author: string; url: string; updatedAt: string }[];
  nextPage: number | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", `/api/v4/projects/${encodeURIComponent(input.project)}/merge_requests`, {
    query: {
      state: input.state ?? "opened", target_branch: input.targetBranch, author_username: input.author, updated_after: input.updatedAfter, order_by: "updated_at",
      page: input.page ?? 1, per_page: input.limit ?? 20,
    },
  });
  const mergeRequests = data.map((m: any) => ({
    iid: m.iid, title: m.title, state: m.state, draft: Boolean(m.draft), sourceBranch: m.source_branch, targetBranch: m.target_branch, author: m.author?.username ?? "", url: m.web_url, updatedAt: m.updated_at,
  }));
  return { mergeRequests, nextPage: Number(headers.get("x-next-page")) || null };
}
