// loki/push-logs@1: Writes up to 1,000 log lines. Repeating it adds nothing.
import { call, type Ctx, nanos } from "../lib/client.ts";

type Input = {
  labels: Record<string, string>;
  lines: { time: string; line: string; labels?: Record<string, string>; metadata?: Record<string, string> }[];
};
type Output = { written: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const streams = new Map<string, { stream: Record<string, string>; values: unknown[][] }>();
  for (const x of input.lines) {
    const stream = { ...input.labels, ...x.labels };
    const key = JSON.stringify(Object.entries(stream).sort());
    if (!streams.has(key)) streams.set(key, { stream, values: [] });
    streams.get(key)!.values.push([nanos(x.time), x.line, ...(x.metadata ? [x.metadata] : [])]);
  }
  await call(ctx, "POST", "/loki/api/v1/push", { json: { streams: [...streams.values()] } });
  return { written: input.lines.length };
}
