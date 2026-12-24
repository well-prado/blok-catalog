// s3/stat-object@1: HeadObject with Bun's built-in S3 client. A missing key is an answer, not an error.
import { client, type Ctx, s3Failure } from "../lib/client";

type Output = { exists: boolean; size: number; contentType: string | null; modifiedAt: string | null; etag: string | null };

export default async function execute(input: { key: string }, ctx: Ctx): Promise<Output> {
  const s3 = client(ctx.connections?.s3);
  try {
    const x = await s3.stat(input.key);
    return { exists: true, size: x.size, contentType: x.type || null, modifiedAt: new Date(x.lastModified).toISOString(), etag: x.etag?.replaceAll('"', "") || null };
  } catch (e) {
    const failed = s3Failure(e, `stat ${input.key}`);
    if (failed?.code === "not_found") return { exists: false, size: 0, contentType: null, modifiedAt: null, etag: null };
    throw failed;
  }
}
