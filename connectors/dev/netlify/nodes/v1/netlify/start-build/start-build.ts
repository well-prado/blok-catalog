// netlify/start-build@1: Builds a site again, for production or for one branch.
// Netlify takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { siteId: string; branch?: string; clearCache?: boolean; title?: string };
type Output = { status: "created" | "maybe_created"; id?: string; deployId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/sites/${encodeURIComponent(input.siteId)}/builds`, {
    query: { branch: input.branch, clear_cache: input.clearCache, title: input.title }, write: true,
  });
  return { status: "created", id: data.id, deployId: data.deploy_id };
}
