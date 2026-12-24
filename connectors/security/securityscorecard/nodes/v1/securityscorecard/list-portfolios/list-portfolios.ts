// securityscorecard/list-portfolios@1: Lists the portfolios: groups of companies you watch.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { portfolios: { portfolioId: string; name: string; description: string; privacy: string | null }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/portfolios");
  return { portfolios: data.entries.map((x: any) => ({ portfolioId: x.id, name: x.name, description: x.description ?? "", privacy: x.privacy ?? null })) };
}
