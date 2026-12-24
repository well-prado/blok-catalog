// dataforseo/search-google@1: Reads Google's results for a keyword in a place, with each site's position.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  keyword: string;
  locationCode: number;
  languageCode: string;
  depth?: number;
  device?: "desktop" | "mobile";
};
type Output = {
  results: { position: number; title: string; url: string; domain: string; snippet: string }[];
  otherItems: unknown[];
  costUsd: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/serp/google/organic/live/advanced", {
    // DataForSEO decodes the keyword as a URL: % and + must come encoded.
    json: [{ keyword: input.keyword.replace(/%/g, "%25").replace(/\+/g, "%2B"), location_code: input.locationCode, language_code: input.languageCode, depth: input.depth, device: input.device }],
  });
  const items: any[] = data.tasks[0].result?.[0]?.items ?? [];
  return {
    results: items.filter((x) => x.type === "organic").map((x) => ({ position: x.rank_group, title: x.title ?? "", url: x.url ?? "", domain: x.domain ?? "", snippet: x.description ?? "" })),
    otherItems: items.filter((x) => x.type !== "organic"), costUsd: data.cost ?? 0,
  };
}
