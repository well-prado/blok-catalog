// loki/query-logs@1: Searches log lines with LogQL.
import { call, fail, type Ctx, nanos, isoOf } from "../lib/client.ts";

type Input = { query: string; from?: string; to?: string; limit?: number; order?: "newest" | "oldest" };
type Output = { lines: { time: string; line: string; labels: unknown }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/loki/api/v1/query_range", {
    query: { query: input.query, start: input.from && nanos(input.from), end: input.to && nanos(input.to), limit: input.limit, direction: input.order === "oldest" ? "forward" : undefined },
  });
  if (data.data.resultType !== "streams") throw fail("invalid_input", "the query counts lines, it does not list them: use loki/query-metric@1");
  const lines = data.data.result.flatMap((x: any) => x.values.map(([ns, line]: [string, string]) => ({ ns: BigInt(ns), line, labels: x.stream })));
  lines.sort((a: any, b: any) => (a.ns === b.ns ? 0 : (a.ns < b.ns) === (input.order === "oldest") ? -1 : 1));
  return { lines: lines.map((x: any) => ({ time: isoOf(String(x.ns)), line: x.line, labels: x.labels })) };
}
