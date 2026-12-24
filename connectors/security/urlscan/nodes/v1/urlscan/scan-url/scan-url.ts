// urlscan/scan-url@1: Asks for a scan of an address.
// urlscan.io takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  url: string;
  visibility: "public" | "unlisted" | "private";
  country?: string;
  tags?: string[];
  userAgent?: string;
  referer?: string;
};
type Output = { status: "created" | "maybe_created"; id?: string; resultUrl?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/v1/scan", {
    json: { url: input.url, visibility: input.visibility, country: input.country, tags: input.tags, customagent: input.userAgent, referer: input.referer }, write: true,
  });
  return { status: "created", id: data.uuid, resultUrl: data.result };
}
