// s3/list-objects@1: ListObjectsV2 with Bun's built-in S3 client. A read: a replayed step just lists again.
import { client, type Ctx, s3Failure } from "../lib/client";

type Input = { prefix?: string; after?: string; limit?: number };
type Output = { objects: { key: string; size: number; modifiedAt: string; etag: string | null }[]; next: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const s3 = client(ctx.connections?.s3);
  try {
    const page = await s3.list({ prefix: input.prefix, startAfter: input.after, maxKeys: input.limit ?? 100 });
    const objects = (page.contents ?? []).map((x) => ({
      key: x.key, size: x.size ?? 0, modifiedAt: x.lastModified ? new Date(x.lastModified).toISOString() : "", etag: x.eTag?.replaceAll('"', "") ?? null,
    }));
    return { objects, next: page.isTruncated ? (objects.at(-1)?.key ?? null) : null };
  } catch (e) {
    throw s3Failure(e, `list ${input.prefix ?? "the bucket"}`);
  }
}
