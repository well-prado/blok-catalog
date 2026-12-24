// loki/query-metric@1: Counts or measures logs with a LogQL metric query, at one moment.
import { call, fail, type Ctx, nanos } from "../lib/client.ts";

type Input = { query: string; at?: string };
type Output = { values: { labels: unknown; value: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/loki/api/v1/query", { query: { query: input.query, time: input.at && nanos(input.at) } });
  if (data.data.resultType === "streams") throw fail("invalid_input", "the query lists lines, it does not count them: use loki/query-logs@1");
  const result = data.data.resultType === "scalar" ? [{ metric: {}, value: data.data.result }] : data.data.result;
  return { values: result.map((x: any) => ({ labels: x.metric, value: Number(x.value[1]) })) };
}
