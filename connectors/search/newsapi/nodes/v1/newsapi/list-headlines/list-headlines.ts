// newsapi/list-headlines@1: Reads the top headlines of a country, a subject or a source.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  country?: string;
  category?: "business" | "entertainment" | "general" | "health" | "science" | "sports" | "technology";
  sources?: string[];
  query?: string;
  limit?: number;
  page?: number;
};
type Output = {
  total: number;
  articles: { title: string; url: string; source: string; author: string | null; description: string | null; content: string | null; imageUrl: string | null; publishedAt: string }[];
};

const articleOf = (x: any) => ({
  title: x.title ?? "", url: x.url, source: x.source?.name ?? "", author: x.author ?? null, description: x.description ?? null,
  content: x.content ?? null, imageUrl: x.urlToImage ?? null, publishedAt: x.publishedAt,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.sources?.length && (input.country || input.category)) throw fail("invalid_input", "sources cannot go with country or category");
  const { data } = await call(ctx, "GET", "/top-headlines", {
    query: { country: input.country, category: input.category, sources: input.sources?.join(","), q: input.query, pageSize: input.limit ?? 20, page: input.page },
  });
  return { total: data.totalResults, articles: data.articles.map(articleOf) };
}
