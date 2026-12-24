// gitea/list-pull-requests@1: Lists a repository's pull requests.
import { call, type Ctx, at, pullOf } from "../lib/client.ts";

type Input = {
  repo: string;
  state?: "open" | "closed" | "all";
  sort?: "oldest" | "recentupdate" | "leastupdate" | "mostcomment" | "leastcomment" | "priority";
  page?: number;
  limit?: number;
};
type Output = {
  pullRequests: { number: number; title: string; state: string; draft: boolean; merged: boolean; sourceBranch: string; targetBranch: string; author: string; url: string; updatedAt: string }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", at(input.repo, "/pulls"), { query: { state: input.state, sort: input.sort, page: input.page, limit: input.limit } });
  return { pullRequests: data.map(pullOf), total: Number(headers.get("x-total-count") ?? data.length) };
}
