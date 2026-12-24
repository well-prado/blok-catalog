// brave-search/search-web@1: Searches the web.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  query: string;
  limit?: number;
  page?: number;
  country?: string;
  language?: string;
  since?: "day" | "week" | "month" | "year";
};
type Output = { results: { title: string; url: string; snippet: string; age: string | null }[]; more: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/web/search", {
    query: {
      q: input.query, count: input.limit ?? 20, offset: input.page, country: input.country, search_lang: input.language,
      freshness: input.since && `p${input.since[0]}`, result_filter: "web", text_decorations: false,
    },
  });
  const results = (data.web?.results ?? []).map((r: any) => ({ title: r.title, url: r.url, snippet: r.description ?? "", age: r.age ?? null }));
  return { results, more: data.query?.more_results_available ?? false };
}
