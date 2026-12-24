// urlscan/search-scans@1: Searches past scans.
import { call, type Ctx } from "../lib/client.ts";

type Input = { query: string; limit?: number; after?: string };
type Output = { scans: { id: string; url: string; domain: string; scannedAt: string }[]; next: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/v1/search/", { query: { q: input.query, size: input.limit ?? 25, search_after: input.after } });
  const last = data.results.at(-1);
  return {
    scans: data.results.map((x: any) => ({ id: x._id, url: x.page?.url ?? x.task?.url ?? "", domain: x.page?.domain ?? "", scannedAt: x.task?.time ?? "" })),
    next: data.has_more && last ? last.sort.join(",") : null,
  };
}
