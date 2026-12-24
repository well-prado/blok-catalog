// supabase/storage-list@1: Lists the files and folders inside a folder of a bucket.
import { call, type Ctx } from "../lib/client.ts";

type Input = { bucket: string; folder?: string; search?: string; limit?: number; offset?: number };
type Output = {
  files: { name: string; isFolder: boolean; size: number | null; contentType: string | null; updatedAt: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/storage/v1/object/list/${encodeURIComponent(input.bucket)}`, {
    json: { prefix: input.folder ?? "", limit: input.limit ?? 100, offset: input.offset ?? 0, search: input.search },
  });
  return {
    files: data.map((x: any) => ({
      name: x.name, isFolder: x.id == null, size: x.metadata?.size ?? null, contentType: x.metadata?.mimetype ?? null, updatedAt: x.updated_at ?? null,
    })),
  };
}
