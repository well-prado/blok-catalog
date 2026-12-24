// twelve-data/get-quote@1: Answers the last price of a symbol and how the day went.
import { call, type Ctx, num } from "../lib/client.ts";

type Input = { symbol: string; exchange?: string };
type Output = {
  symbol: string;
  name: string;
  exchange: string | null;
  currency: string | null;
  price: number;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  previousClose: number | null;
  changePercent: number | null;
  marketOpen: boolean;
  at: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data: q } = await call(ctx, "GET", "/quote", { query: { symbol: input.symbol, exchange: input.exchange } });
  return {
    symbol: q.symbol, name: q.name, exchange: q.exchange ?? null, currency: q.currency ?? null, price: Number(q.close), open: num(q.open), high: num(q.high), low: num(q.low), volume: num(q.volume),
    previousClose: num(q.previous_close), changePercent: num(q.percent_change), marketOpen: q.is_market_open === true, at: new Date((q.last_quote_at ?? q.timestamp) * 1000).toISOString(),
  };
}
