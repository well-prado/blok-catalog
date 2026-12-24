// serper/search-news@1: Searches Google News.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  query: string;
  country?: string;
  language?: string;
  limit?: number;
  since?: "hour" | "day" | "week" | "month" | "year";
};
type Output = {
  results: { title: string; url: string; snippet: string; source: string; date: string; imageUrl: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/news", {
    json: { q: input.query, gl: input.country, hl: input.language, num: input.limit, tbs: input.since && `qdr:${input.since[0]}` },
  });
  const results = (data.news ?? []).map((r: any) => ({
    title: r.title ?? "", url: r.link, snippet: r.snippet ?? "", source: r.source ?? "", date: r.date ?? "", imageUrl: r.imageUrl ?? null,
  }));
  return { results };
}
