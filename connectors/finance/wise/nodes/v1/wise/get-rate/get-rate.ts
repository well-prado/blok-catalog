// wise/get-rate@1: Reads the exchange rate of a pair, now or at a moment.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { source: string; target: string; at?: string };
type Output = { rate: number; at: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/rates", { query: { source: input.source, target: input.target, time: input.at } });
  if (!data[0]) throw fail("not_found", `Wise has no rate from ${input.source} to ${input.target}`);
  return { rate: data[0].rate, at: data[0].time };
}
