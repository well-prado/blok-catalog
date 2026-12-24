// jina/search@1: Searches the web and answers the top pages with their text as Markdown.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = { query: string; sites?: string[] };
type Output = { results: { url: string; title: string; description: string; content: string; tokens: number }[] };

const page = (p: any) => ({
  url: p.url ?? "", title: p.title ?? "", description: p.description ?? "", content: p.content ?? "", tokens: p.usage?.tokens ?? 0,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!connection(ctx).apiKey) throw new Error("the jina connection has no apiKey field, which search needs");
  const sites = (input.sites ?? []).map((site) => `site=${encodeURIComponent(site)}`).join("&");
  const { data } = await call(ctx, "GET", `/${encodeURIComponent(input.query)}${sites && "?"}${sites}`);
  return { results: data.data.map(page) };
}
