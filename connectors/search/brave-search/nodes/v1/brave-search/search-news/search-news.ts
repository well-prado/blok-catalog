// brave-search/search-news@1: Searches the news, newest and most relevant first.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  query: string;
  limit?: number;
  country?: string;
  language?: string;
  since?: "day" | "week" | "month" | "year";
};
type Output = {
  results: { title: string; url: string; snippet: string; source: string | null; age: string | null; imageUrl: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/news/search", {
    query: { q: input.query, count: input.limit ?? 20, country: input.country, search_lang: input.language, freshness: input.since && `p${input.since[0]}` },
  });
  const results = (data.results ?? []).map((r: any) => ({
    title: r.title, url: r.url, snippet: r.description ?? "", source: r.meta_url?.hostname ?? null, age: r.age ?? null, imageUrl: r.thumbnail?.src ?? null,
  }));
  return { results };
}
