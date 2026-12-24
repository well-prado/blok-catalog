// brightdata/list-records@1: Reads the rows of a collection that is ready, in parts of 1000 or more.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { collectionId: string; part?: number; partSize?: number };
type Output = { records: unknown[]; more: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const size = input.partSize ?? 1000;
  const { data, status } = await call(ctx, "GET", `/datasets/v3/snapshot/${encodeURIComponent(input.collectionId)}`, {
    query: { format: "json", batch_size: size, part: input.part ?? 1 },
  });
  if (status === 202 || !Array.isArray(data)) throw fail("conflict", data?.message ?? "the collection is not ready");
  return { records: data, more: data.length === size };
}
