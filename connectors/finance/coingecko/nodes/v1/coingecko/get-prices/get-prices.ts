// coingecko/get-prices@1: Reads the price of coins in one or more currencies.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { coins: string[]; currencies: string[] };
type Output = {
  prices: { coin: string; currency: string; price: number; change24h: number | null; updatedAt: number }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/simple/price", {
    query: { ids: input.coins.join(","), vs_currencies: input.currencies.join(","), include_24hr_change: true, include_last_updated_at: true },
  });
  const missing = input.coins.filter((coin) => !data[coin]);
  if (missing.length) throw fail("not_found", `CoinGecko has no coin with the id ${missing.join(", ")}`);
  const unknown = input.currencies.filter((currency) => data[input.coins[0]!][currency.toLowerCase()] === undefined);
  if (unknown.length) throw fail("invalid_input", `CoinGecko does not price ${input.coins[0]} in ${unknown.join(", ")}`);
  return {
    prices: input.coins.flatMap((coin) => input.currencies.map((currency) => ({
      coin, currency, price: data[coin][currency.toLowerCase()], change24h: data[coin][`${currency.toLowerCase()}_24h_change`] ?? null, updatedAt: data[coin].last_updated_at ?? 0,
    }))),
  };
}
