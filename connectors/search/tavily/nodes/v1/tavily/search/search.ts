// tavily/search@1: Searches the web and answers each result's text, best first, with an answer if asked.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  query: string;
  limit?: number;
  depth?: "ultra-fast" | "fast" | "basic" | "advanced";
  topic?: "general" | "news" | "finance";
  since?: "day" | "week" | "month" | "year";
  answer?: boolean;
  fullText?: boolean;
  includeDomains?: string[];
  excludeDomains?: string[];
  country?: string;
};
type Output = {
  answer: string | null;
  results: { title: string; url: string; content: string; score: number; publishedAt: string | null; fullText?: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/search", {
    json: {
      query: input.query, max_results: input.limit ?? 10, search_depth: input.depth, topic: input.topic, time_range: input.since, include_answer: input.answer,
      include_raw_content: input.fullText ? "markdown" : undefined, include_domains: input.includeDomains, exclude_domains: input.excludeDomains, country: input.country,
    },
  });
  const results = data.results.map((r: any) => ({
    title: r.title ?? "", url: r.url, content: r.content ?? "", score: r.score ?? 0, publishedAt: r.published_date ?? null,
    ...(input.fullText ? { fullText: r.raw_content ?? null } : {}),
  }));
  return { answer: data.answer ?? null, results };
}
