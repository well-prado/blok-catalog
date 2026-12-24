// cloudflare/list-zones@1: Lists the sites of the account.
import { call, type Ctx } from "../lib/client.ts";

type Input = { name?: string; page?: number; limit?: number };
type Output = { zones: { id: string; name: string; status: string }[]; total: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/zones", { query: { name: input.name, page: input.page, per_page: input.limit } });
  return { zones: data.result.map((z: any) => ({ id: z.id, name: z.name, status: z.status })), total: data.result_info?.total_count ?? data.result.length };
}
