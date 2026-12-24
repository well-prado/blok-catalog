// getresponse/list-campaigns@1: Lists the contact lists.
import { call, type Ctx } from "../lib/client.ts";

type Input = { name?: string; limit?: number };
type Output = { campaigns: { id: string; name: string; default: boolean }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/campaigns", { query: { "query[name]": input.name, perPage: input.limit ?? 100 } });
  return { campaigns: data.map((c: any) => ({ id: c.campaignId, name: c.name, default: String(c.isDefault) === "true" })) };
}
