// influxdb/query@1: Runs an InfluxQL SELECT, on InfluxDB 2, 3 and Cloud.
import { call, type Ctx } from "../lib/client.ts";

type Input = { bucket: string; q: string; params?: Record<string, unknown> };
type Output = { rows: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/query", { query: { db: input.bucket, q: input.q, params: input.params && JSON.stringify(input.params) } });
  const series: any[] = data.results?.[0]?.series ?? [];
  return { rows: series.flatMap((x) => x.values.map((v: unknown[]) => ({ ...x.tags, ...Object.fromEntries(x.columns.map((c: string, i: number) => [c, v[i]])) }))) };
}
