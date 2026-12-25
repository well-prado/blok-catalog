// twelve-data/search-symbol@1: Finds the symbol of a company, fund or currency.
import { call, type Ctx } from "../lib/client.ts";

type Input = { text: string; limit?: number };
type Output = {
  symbols: { symbol: string; name: string; exchange: string; type: string; country: string; currency: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/symbol_search", { query: { symbol: input.text, outputsize: input.limit } });
  return {
    symbols: data.data.map((x: any) => ({ symbol: x.symbol, name: x.instrument_name, exchange: x.exchange, type: x.instrument_type, country: x.country ?? "", currency: x.currency ?? "" })),
  };
}
