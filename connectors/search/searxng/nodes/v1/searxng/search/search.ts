// searxng/search@1: Searches and answers the results of every engine the server uses.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  query: string;
  categories?: string;
  engines?: string;
  language?: string;
  timeRange?: "day" | "month" | "year";
  safeSearch?: number;
  page?: number;
};
type Output = {
  results: { title: string; url: string; content: string; engine: string; publishedAt: string | null }[];
  suggestions: string[];
  answers: string[];
  unresponsive: string[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/search", {
    query: {
      q: input.query, format: "json", categories: input.categories, engines: input.engines, language: input.language, time_range: input.timeRange, safesearch: input.safeSearch, pageno: input.page,
    },
  });
  return {
    results: data.results.map((r: any) => ({ title: r.title ?? "", url: r.url, content: r.content ?? "", engine: r.engine ?? "", publishedAt: r.publishedDate ?? null })),
    suggestions: data.suggestions ?? [], answers: (data.answers ?? []).map((x: any) => (typeof x === "string" ? x : (x.answer ?? ""))),
    unresponsive: (data.unresponsive_engines ?? []).map((x: any) => x.join(": ")),
  };
}
