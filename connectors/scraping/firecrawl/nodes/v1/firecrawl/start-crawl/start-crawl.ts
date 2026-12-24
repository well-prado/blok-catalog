// firecrawl/start-crawl@1: Starts reading a whole site; get-crawl reads the pages, or a webhook gets them.
// Firecrawl takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  url: string;
  limit?: number;
  includePaths?: string[];
  excludePaths?: string[];
  maxDepth?: number;
  wholeDomain?: boolean;
  webhookUrl?: string;
};
type Output = { status: "started" | "maybe_started"; crawlId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const { data } = await call(ctx, "POST", "/crawl", {
    json: {
      url: input.url, limit: input.limit ?? 100, includePaths: input.includePaths, excludePaths: input.excludePaths,
      maxDiscoveryDepth: input.maxDepth, crawlEntireDomain: input.wholeDomain, scrapeOptions: { formats: ["markdown"] },
      webhook: input.webhookUrl ? { url: input.webhookUrl, events: ["page", "completed", "failed"] } : undefined,
    },
    write: true,
  });
  return { status: "started", crawlId: data.id };
}
