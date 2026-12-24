// tavily/map-site@1: Lists a site's addresses without reading the pages.
import { call, type Ctx } from "../lib/client.ts";

type Input = { url: string; instructions?: string; limit?: number; maxDepth?: number };
type Output = { urls: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/map", { json: { url: input.url, instructions: input.instructions, limit: input.limit, max_depth: input.maxDepth, allow_external: false } });
  return { urls: data.results ?? [] };
}
