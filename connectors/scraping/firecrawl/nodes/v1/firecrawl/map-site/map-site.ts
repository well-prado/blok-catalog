// firecrawl/map-site@1: Lists the addresses of a site, fast, without reading the pages.
import { call, type Ctx } from "../lib/client.ts";

type Input = { url: string; search?: string; limit?: number };
type Output = { links: { url: string; title: string | null; description: string | null }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/map", { json: { url: input.url, search: input.search, limit: input.limit } });
  return { links: (data.links ?? []).map((l: any) => ({ url: l.url, title: l.title ?? null, description: l.description ?? null })) };
}
