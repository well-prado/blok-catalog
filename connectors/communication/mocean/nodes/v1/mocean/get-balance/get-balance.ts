// mocean/get-balance@1: Reads the account's balance.
import { call, type Ctx, checked } from "../lib/client.ts";

type Input = {  };
type Output = { balance: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/account/balance", { query: { "mocean-resp-format": "json" } });
  return { balance: Number(checked(data, "sms").value) };
}
