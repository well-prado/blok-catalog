// tavily/extract-pages@1: Reads up to 20 pages as Markdown; those it could not read come apart.
import { call, type Ctx } from "../lib/client.ts";

type Input = { urls: string[]; query?: string; depth?: "basic" | "advanced" };
type Output = { pages: { url: string; markdown: string }[]; failed: { url: string; error: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/extract", { json: { urls: input.urls, query: input.query, extract_depth: input.depth, format: "markdown" } });
  return {
    pages: (data.results ?? []).map((r: any) => ({ url: r.url, markdown: r.raw_content ?? "" })),
    failed: (data.failed_results ?? []).map((r: any) => ({ url: r.url ?? "", error: r.error ?? "" })),
  };
}
