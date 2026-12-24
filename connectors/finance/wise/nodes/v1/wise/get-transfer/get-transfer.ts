// wise/get-transfer@1: Reads where a transfer is.
import { call, type Ctx, transferOf } from "../lib/client.ts";

type Input = { id: string };
type Output = {
  id: string;
  status: string;
  sourceCurrency: string;
  sourceAmount: number | null;
  targetCurrency: string;
  targetAmount: number | null;
  rate: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return transferOf((await call(ctx, "GET", `/transfers/${encodeURIComponent(input.id)}`)).data);
}
