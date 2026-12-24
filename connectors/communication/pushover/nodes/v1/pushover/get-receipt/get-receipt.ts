// pushover/get-receipt@1: Says whether an emergency notification was acknowledged. Ask at most every 5 seconds.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = { receipt: string };
type Output = {
  acknowledged: boolean;
  acknowledgedAt: number | null;
  acknowledgedBy: string | null;
  expired: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/1/receipts/${encodeURIComponent(input.receipt)}.json`, { query: { token: connection(ctx).token } });
  return { acknowledged: data.acknowledged === 1, acknowledgedAt: data.acknowledged_at || null, acknowledgedBy: data.acknowledged_by || null, expired: data.expired === 1 };
}
