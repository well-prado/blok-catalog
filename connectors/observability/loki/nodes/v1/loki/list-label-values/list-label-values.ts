// loki/list-label-values@1: Lists the values a label has, e.g. every app that logs.
import { call, type Ctx, nanos } from "../lib/client.ts";

type Input = { label: string; from?: string; to?: string; query?: string };
type Output = { values: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/loki/api/v1/label/${input.label}/values`, { query: { start: input.from && nanos(input.from), end: input.to && nanos(input.to), query: input.query } });
  return { values: data.data ?? [] };
}
