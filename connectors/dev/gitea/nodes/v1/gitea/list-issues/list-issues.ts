// gitea/list-issues@1: Lists a repository's issues, the newest first.
import { call, type Ctx, at, issueOf } from "../lib/client.ts";

type Input = {
  repo: string;
  state?: "open" | "closed" | "all";
  labels?: string[];
  query?: string;
  updatedAfter?: string;
  page?: number;
  limit?: number;
};
type Output = {
  issues: { number: number; title: string; body: string; state: string; labels: string[]; assignees: string[]; author: string; dueDate: string | null; url: string; createdAt: string; updatedAt: string }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", at(input.repo, "/issues"), {
    query: { state: input.state, labels: input.labels?.join(","), q: input.query, since: input.updatedAfter, page: input.page, limit: input.limit, type: "issues" },
  });
  return { issues: data.map(issueOf), total: Number(headers.get("x-total-count") ?? data.length) };
}
