// github/list-releases@1: Lists a repository's releases, newest first.
import { call, type Ctx, at, hasNext, releaseOf } from "../lib/client.ts";

type Input = { owner: string; repo: string; perPage?: number; page?: number };
type Output = {
  releases: { id: number; tag: string; name: string | null; body: string | null; draft: boolean; prerelease: boolean; url: string; publishedAt: string | null; assets: { name: string; size: number; url: string }[] }[];
  hasMore: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", `${at(input)}/releases`, { query: { per_page: input.perPage, page: input.page } });
  return { releases: data.map(releaseOf), hasMore: hasNext(headers) };
}
