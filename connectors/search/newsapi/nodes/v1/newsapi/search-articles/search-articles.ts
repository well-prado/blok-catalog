// newsapi/search-articles@1: Searches articles by words, site, language and date.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  query?: string;
  searchIn?: ("title" | "description" | "content")[];
  domains?: string[];
  excludeDomains?: string[];
  sources?: string[];
  language?: string;
  from?: string;
  to?: string;
  sortBy?: "relevancy" | "popularity" | "publishedAt";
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
  if (!input.query && !input.domains?.length && !input.sources?.length) throw fail("invalid_input", "give query, domains or sources");
  const { data } = await call(ctx, "GET", "/everything", {
    query: {
      q: input.query, searchIn: input.searchIn?.join(","), domains: input.domains?.join(","), excludeDomains: input.excludeDomains?.join(","),
      sources: input.sources?.join(","), language: input.language, from: input.from, to: input.to, sortBy: input.sortBy, pageSize: input.limit ?? 20, page: input.page,
    },
  });
  return { total: data.totalResults, articles: data.articles.map(articleOf) };
}
