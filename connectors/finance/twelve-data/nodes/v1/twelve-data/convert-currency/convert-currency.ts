// twelve-data/convert-currency@1: Answers the rate between two currencies, and an amount converted. For billing,
// keep the rate you used.
import { call, type Ctx } from "../lib/client.ts";

type Input = { from: string; to: string; amount?: number };
type Output = { rate: number; amount: number; at: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const amount = input.amount ?? 1;
  const { data } = await call(ctx, "GET", "/exchange_rate", { query: { symbol: `${input.from}/${input.to}` } });
  return { rate: data.rate, amount: amount * data.rate, at: new Date(data.timestamp * 1000).toISOString() };
}
