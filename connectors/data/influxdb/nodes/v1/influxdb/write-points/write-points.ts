// influxdb/write-points@1: Writes up to 5,000 points. Repeating it leaves the same points.
import { call, connection, type Ctx, lineOf } from "../lib/client.ts";

type Input = {
  bucket: string;
  points: { measurement: string; tags?: Record<string, string>; fields: Record<string, unknown>; time: string }[];
  integers?: string[];
};
type Output = { written: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/api/v2/write", {
    query: { org: connection(ctx).org, bucket: input.bucket, precision: "ms" }, headers: { "content-type": "text/plain; charset=utf-8" },
    body: input.points.map((p) => lineOf(p, input.integers)).join("\n"),
  });
  return { written: input.points.length };
}
