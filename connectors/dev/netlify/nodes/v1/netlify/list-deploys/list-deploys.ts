// netlify/list-deploys@1: Lists a site's deploys, the newest first.
import { call, type Ctx, deployOf } from "../lib/client.ts";

type Input = { siteId: string; branch?: string; state?: string; production?: boolean; limit?: number; page?: number };
type Output = {
  deploys: { id: string; state: string; context: string; branch: string | null; commit: string | null; url: string; error: string | null; createdAt: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/sites/${encodeURIComponent(input.siteId)}/deploys`, {
    query: { branch: input.branch, state: input.state, production: input.production, per_page: input.limit ?? 20, page: input.page },
  });
  return { deploys: data.map(deployOf) };
}
