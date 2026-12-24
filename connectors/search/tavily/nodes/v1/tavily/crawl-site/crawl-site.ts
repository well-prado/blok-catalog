// tavily/crawl-site@1: Follows a site's links and reads the pages, in one call of up to 150 seconds.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  url: string;
  instructions?: string;
  limit?: number;
  maxDepth?: number;
  selectPaths?: string[];
  excludePaths?: string[];
};
type Output = { pages: { url: string; markdown: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/crawl", {
    json: {
      url: input.url, instructions: input.instructions, limit: input.limit, max_depth: input.maxDepth, select_paths: input.selectPaths,
      exclude_paths: input.excludePaths, allow_external: false, format: "markdown",
    },
  });
  return { pages: (data.results ?? []).map((r: any) => ({ url: r.url, markdown: r.raw_content ?? "" })) };
}
