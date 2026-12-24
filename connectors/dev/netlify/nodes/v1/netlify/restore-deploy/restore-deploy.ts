// netlify/restore-deploy@1: Publishes an earlier deploy again, e.g. to undo a bad release.
import { call, type Ctx, deployOf } from "../lib/client.ts";

type Input = { siteId: string; deployId: string };
type Output = {
  deploy: { id: string; state: string; context: string; branch: string | null; commit: string | null; url: string; error: string | null; createdAt: string };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return { deploy: deployOf((await call(ctx, "POST", `/sites/${encodeURIComponent(input.siteId)}/deploys/${encodeURIComponent(input.deployId)}/restore`)).data) };
}
