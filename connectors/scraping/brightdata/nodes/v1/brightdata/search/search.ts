// brightdata/search@1: Searches Google and answers the results as data.
import { call, connection, fail, type Ctx, refused } from "../lib/client.ts";

type Input = { query: string; country?: string; language?: string; start?: number };
type Output = { results: { title: string; url: string; snippet: string; position: number }[]; raw: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { serpZone } = connection(ctx);
  if (!serpZone) throw new Error("the brightdata connection has no serpZone field");
  const query = { q: input.query, gl: input.country, hl: input.language, start: input.start?.toString(), brd_json: "1" };
  const url = `https://www.google.com/search?${new URLSearchParams(JSON.parse(JSON.stringify(query)))}`;
  const { data, headers } = await call(ctx, "POST", "/request", { json: { zone: serpZone, url, format: "raw" } });
  refused(headers);
  if (!data) throw fail("upstream_unavailable", "Bright Data answered a page instead of data");
  return {
    results: (data.organic ?? []).map((r: any, k: number) => ({ title: r.title ?? "", url: r.link ?? "", snippet: r.description ?? "", position: r.rank ?? k + 1 })),
    raw: data,
  };
}
