// supabase/storage-delete@1: Deletes files from a bucket. Those that were not there are left out of the answer.
import { call, type Ctx } from "../lib/client.ts";

type Input = { bucket: string; paths: string[] };
type Output = { deleted: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "DELETE", `/storage/v1/object/${encodeURIComponent(input.bucket)}`, { json: { prefixes: input.paths } });
  return { deleted: data.map((x: any) => x.name) };
}
