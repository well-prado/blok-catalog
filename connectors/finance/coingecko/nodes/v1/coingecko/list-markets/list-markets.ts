// coingecko/list-markets@1: Lists coins by market value, with price, volume and change, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { currency: string; coins?: string[]; category?: string; limit?: number; page?: number };
type Output = {
  coins: { id: string; symbol: string; name: string; price: number | null; marketCap: number | null; rank: number | null; volume24h: number | null; change24h: number | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/coins/markets", {
    query: { vs_currency: input.currency, ids: input.coins?.join(","), category: input.category, order: "market_cap_desc", per_page: input.limit ?? 50, page: input.page },
  });
  return {
    coins: data.map((c: any) => ({
      id: c.id, symbol: c.symbol, name: c.name, price: c.current_price ?? null, marketCap: c.market_cap ?? null, rank: c.market_cap_rank ?? null,
      volume24h: c.total_volume ?? null, change24h: c.price_change_percentage_24h ?? null,
    })),
  };
}
