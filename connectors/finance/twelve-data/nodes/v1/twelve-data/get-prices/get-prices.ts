// twelve-data/get-prices@1: Answers past prices, newest first, up to 5,000.
import { call, type Ctx, num } from "../lib/client.ts";

type Input = {
  symbol: string;
  exchange?: string;
  interval: "1min" | "5min" | "15min" | "30min" | "45min" | "1h" | "2h" | "4h" | "8h" | "1day" | "1week" | "1month";
  count?: number;
  from?: string;
  to?: string;
  timezone?: string;
};
type Output = {
  symbol: string;
  currency: string | null;
  prices: { at: string; open: number; high: number; low: number; close: number; volume: number | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/time_series", {
    query: { symbol: input.symbol, exchange: input.exchange, interval: input.interval, outputsize: input.count, start_date: input.from, end_date: input.to, timezone: input.timezone },
  });
  return {
    symbol: data.meta.symbol, currency: data.meta.currency ?? data.meta.symbol.split("/")[1] ?? null,
    prices: data.values.map((v: any) => ({ at: v.datetime, open: Number(v.open), high: Number(v.high), low: Number(v.low), close: Number(v.close), volume: num(v.volume) })),
  };
}
