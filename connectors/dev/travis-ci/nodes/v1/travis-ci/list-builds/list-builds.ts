// travis-ci/list-builds@1: Lists a repository's builds, the newest first.
import { call, type Ctx, buildOf } from "../lib/client.ts";

type Input = { repo: string; branch?: string; state?: string; limit?: number; offset?: number };
type Output = {
  builds: { id: string; number: string; state: string; event: string; seconds: number | null; branch: string | null; startedAt: string | null; finishedAt: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/repo/${encodeURIComponent(input.repo)}/builds`, {
    query: { "branch.name": input.branch, state: input.state, sort_by: "started_at:desc", limit: input.limit ?? 25, offset: input.offset },
  });
  return { builds: data.builds.map(buildOf) };
}
