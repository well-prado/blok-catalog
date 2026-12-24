// notion/search@1: Finds pages and databases by title, among those shared with the integration.
import { call, type Ctx, pageOf, plain } from "../lib/client.ts";

type Input = {
  query?: string;
  type?: "page" | "database";
  newestFirst?: boolean;
  pageSize?: number;
  startCursor?: string;
};
type Output = {
  results: { id: string; type: "page" | "database"; title: string; url: string; updatedAt: string }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v1/search", {
    json: {
      query: input.query, filter: input.type && { property: "object", value: input.type }, page_size: input.pageSize, start_cursor: input.startCursor,
      sort: input.newestFirst ? { timestamp: "last_edited_time", direction: "descending" } : undefined,
    },
  });
  const results = data.results.map((x: any) => ({
    id: x.id, type: x.object, title: x.object === "database" ? plain(x.title) : pageOf(x).title, url: x.url ?? "", updatedAt: x.last_edited_time ?? "",
  }));
  return { results, nextCursor: data.next_cursor ?? null };
}
