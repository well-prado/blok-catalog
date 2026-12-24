// wise/list-balances@1: Lists a profile's balances.
import { call, type Ctx } from "../lib/client.ts";

type Input = { profileId: string };
type Output = {
  balances: { id: string; currency: string; amount: number; reserved: number; type: string; name: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/profiles/${encodeURIComponent(input.profileId)}/balances`, { query: { types: "STANDARD,SAVINGS" } });
  return {
    balances: data.map((x: any) => ({ id: String(x.id), currency: x.currency, amount: x.amount.value, reserved: x.reservedAmount?.value ?? 0, type: x.type, name: x.name ?? null })),
  };
}
