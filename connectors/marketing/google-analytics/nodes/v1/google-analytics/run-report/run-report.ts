// google-analytics/run-report@1: Runs a report over a period.
import { call, type Ctx, rowsOf } from "../lib/client.ts";

type Input = {
  propertyId: string;
  metrics: string[];
  dimensions?: string[];
  limit?: number;
  from: string;
  to: string;
  orderBy?: string;
  offset?: number;
};
type Output = { rows: unknown[]; total: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/v1beta/properties/${input.propertyId}:runReport`, {
    json: {
      dateRanges: [{ startDate: input.from, endDate: input.to }],
      metrics: input.metrics.map((name) => ({ name })), dimensions: input.dimensions?.map((name) => ({ name })),
      orderBys: input.orderBy && [{ metric: { metricName: input.orderBy }, desc: true }],
      limit: String(input.limit ?? 1000), offset: input.offset && String(input.offset),
    },
  });
  return { rows: rowsOf(data), total: data.rowCount ?? 0 };
}
