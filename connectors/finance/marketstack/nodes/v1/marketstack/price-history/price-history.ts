// marketstack/price-history@1: Reads the closed days of a stock, the newest first, a page at a time.
import { call, type Ctx, priceOf } from "../lib/client.ts";

type Input = { symbol: string; from?: string; to?: string; limit?: number; offset?: number };
type Output = {
  prices: { symbol: string; name: string | null; exchange: string | null; date: string; currency: string | null; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null; adjustedClose: number | null }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/eod", {
    query: { symbols: input.symbol, date_from: input.from, date_to: input.to, sort: "DESC", limit: input.limit ?? 100, offset: input.offset },
  });
  return { prices: data.data.map(priceOf), total: data.pagination.total };
}
