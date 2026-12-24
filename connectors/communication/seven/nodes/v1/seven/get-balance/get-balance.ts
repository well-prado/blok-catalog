// seven/get-balance@1: Reads the account's credit.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { amount: number; currency: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/balance");
  return { amount: data.amount, currency: data.currency };
}
