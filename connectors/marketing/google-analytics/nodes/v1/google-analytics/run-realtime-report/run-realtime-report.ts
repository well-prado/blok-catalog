// google-analytics/run-realtime-report@1: Reports the last 30 minutes.
import { call, type Ctx, rowsOf } from "../lib/client.ts";

type Input = { propertyId: string; metrics: string[]; dimensions?: string[]; limit?: number };
type Output = { rows: unknown[]; total: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/v1beta/properties/${input.propertyId}:runRealtimeReport`, {
    json: { metrics: input.metrics.map((name) => ({ name })), dimensions: input.dimensions?.map((name) => ({ name })), limit: String(input.limit ?? 1000) },
  });
  return { rows: rowsOf(data), total: data.rowCount ?? 0 };
}
