// dataforseo/get-search-volume@1: Tells how often keywords are searched a month, their competition and cost per
// click.
import { call, type Ctx } from "../lib/client.ts";

type Input = { keywords: string[]; locationCode?: number; languageCode?: string };
type Output = {
  keywords: { keyword: string; monthlySearches: number | null; competition: string | null; cpc: number | null; months: { year: number; month: number; searches: number | null }[] }[];
  costUsd: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/keywords_data/google_ads/search_volume/live", {
    json: [{ keywords: input.keywords, location_code: input.locationCode, language_code: input.languageCode }],
  });
  const keywords = (data.tasks[0].result ?? []).map((k: any) => ({
    keyword: k.keyword, monthlySearches: k.search_volume ?? null, competition: k.competition ?? null, cpc: k.cpc ?? null,
    months: (k.monthly_searches ?? []).map((m: any) => ({ year: m.year, month: m.month, searches: m.search_volume ?? null })),
  }));
  return { keywords, costUsd: data.cost ?? 0 };
}
