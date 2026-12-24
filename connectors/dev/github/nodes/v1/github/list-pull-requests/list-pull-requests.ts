// github/list-pull-requests@1: Lists a repository's pull requests, newest first.
import { call, type Ctx, at, hasNext, pullOf } from "../lib/client.ts";

type Input = {
  owner: string;
  repo: string;
  state?: "open" | "closed" | "all";
  base?: string;
  head?: string;
  perPage?: number;
  page?: number;
};
type Output = {
  pullRequests: { number: number; title: string; state: "open" | "closed"; draft: boolean; merged: boolean; body: string; author: string | null; head: string; headSha: string; base: string; url: string; createdAt: string; updatedAt: string }[];
  hasMore: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", `${at(input)}/pulls`, {
    query: { state: input.state, base: input.base, head: input.head, per_page: input.perPage, page: input.page },
  });
  return { pullRequests: data.map(pullOf), hasMore: hasNext(headers) };
}
