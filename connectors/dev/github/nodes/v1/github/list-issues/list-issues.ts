// github/list-issues@1: Lists a repository's issues, newest first; pull requests are left out unless asked for.
import { call, type Ctx, at, hasNext, issueOf } from "../lib/client.ts";

type Input = {
  owner: string;
  repo: string;
  state?: "open" | "closed" | "all";
  labels?: string[];
  assignee?: string;
  since?: string;
  includePullRequests?: boolean;
  perPage?: number;
  page?: number;
};
type Output = {
  issues: { number: number; title: string; state: "open" | "closed"; body: string; author: string | null; labels: string[]; assignees: string[]; isPullRequest: boolean; comments: number; url: string; createdAt: string; updatedAt: string; closedAt: string | null }[];
  hasMore: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", `${at(input)}/issues`, {
    query: { state: input.state, labels: input.labels?.join(","), assignee: input.assignee, since: input.since, per_page: input.perPage, page: input.page },
  });
  const issues = data.map(issueOf).filter((x: Output["issues"][number]) => input.includePullRequests || !x.isPullRequest);
  return { issues, hasMore: hasNext(headers) };
}
