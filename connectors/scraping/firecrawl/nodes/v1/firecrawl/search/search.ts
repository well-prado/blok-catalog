// firecrawl/search@1: Searches the web and, if asked, reads each result's page.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  query: string;
  limit?: number;
  read?: boolean;
  country?: string;
  location?: string;
  since?: "hour" | "day" | "week" | "month" | "year";
};
type Output = { results: { title: string; url: string; snippet: string; markdown?: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/search", {
    json: {
      query: input.query, limit: input.limit ?? 10, sources: [{ type: "web" }], country: input.country, location: input.location,
      tbs: input.since && `qdr:${input.since[0]}`, scrapeOptions: input.read ? { formats: ["markdown"] } : undefined,
    },
  });
  const results = (data.data?.web ?? []).map((r: any) => ({
    title: r.title ?? "", url: r.url, snippet: r.description ?? "", ...(r.markdown === undefined ? {} : { markdown: r.markdown }),
  }));
  return { results };
}
