// github/search-issues@1: Finds issues and pull requests with GitHub's search, for example repo:ada/shop is:open
// label:bug.
import { call, type Ctx, issueOf } from "../lib/client.ts";

type Input = {
  query: string;
  sort?: "created" | "updated" | "comments";
  order?: "asc" | "desc";
  perPage?: number;
  page?: number;
};
type Output = {
  total: number;
  issues: { number: number; title: string; state: "open" | "closed"; body: string; author: string | null; labels: string[]; assignees: string[]; isPullRequest: boolean; comments: number; url: string; createdAt: string; updatedAt: string; closedAt: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/search/issues", {
    query: { q: input.query, sort: input.sort, order: input.order, per_page: input.perPage, page: input.page },
  });
  return { total: data.total_count, issues: data.items.map(issueOf) };
}
