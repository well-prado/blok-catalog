// influxdb/query-sql@1: Runs a SQL SELECT, on InfluxDB 3.
import { call, type Ctx } from "../lib/client.ts";

type Input = { database: string; sql: string; params?: Record<string, unknown> };
type Output = { rows: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/api/v3/query_sql", { json: { db: input.database, q: input.sql, params: input.params, format: "json" } });
  return { rows: data };
}
