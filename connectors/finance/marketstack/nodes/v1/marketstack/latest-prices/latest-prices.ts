// marketstack/latest-prices@1: Reads the last closed day of up to 100 stocks.
import { call, type Ctx, priceOf } from "../lib/client.ts";

type Input = { symbols: string[] };
type Output = {
  prices: { symbol: string; name: string | null; exchange: string | null; date: string; currency: string | null; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null; adjustedClose: number | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/eod/latest", { query: { symbols: input.symbols.join(","), limit: input.symbols.length } });
  return { prices: data.data.map(priceOf) };
}
