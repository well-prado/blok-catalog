// github/list-commits@1: Lists a branch's commits, newest first.
import { call, type Ctx, at, hasNext } from "../lib/client.ts";

type Input = {
  owner: string;
  repo: string;
  ref?: string;
  path?: string;
  since?: string;
  until?: string;
  perPage?: number;
  page?: number;
};
type Output = {
  commits: { sha: string; message: string; author: string | null; date: string | null; url: string }[];
  hasMore: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", `${at(input)}/commits`, {
    query: { sha: input.ref, path: input.path, since: input.since, until: input.until, per_page: input.perPage, page: input.page },
  });
  return {
    commits: data.map((c: any) => ({
      sha: c.sha, message: c.commit.message, author: c.author?.login ?? c.commit.author?.name ?? null, date: c.commit.author?.date ?? null, url: c.html_url,
    })),
    hasMore: hasNext(headers),
  };
}
