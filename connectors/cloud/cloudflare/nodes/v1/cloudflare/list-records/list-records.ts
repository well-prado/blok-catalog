// cloudflare/list-records@1: Lists a site's DNS records.
import { call, type Ctx, recordOf } from "../lib/client.ts";

type Input = { zoneId: string; name?: string; type?: string; page?: number; limit?: number };
type Output = {
  records: { id: string; type: string; name: string; content: string | null; ttl: number; proxied: boolean; comment: string | null }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/zones/${encodeURIComponent(input.zoneId)}/dns_records`, { query: { "name.exact": input.name, type: input.type, page: input.page, per_page: input.limit } });
  return { records: data.result.map(recordOf), total: data.result_info?.total_count ?? data.result.length };
}
