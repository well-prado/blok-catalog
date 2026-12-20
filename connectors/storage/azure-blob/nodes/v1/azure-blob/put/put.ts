// azure-blob/put@1: uploads an object as a block blob (Put Blob, x-ms-blob-type BlockBlob) into the connection's
// container, from text (body) or base64 (contentBase64), 5 MB at most. Writing the same bytes to the same key again
// leaves the same blob, so a replayed step simply writes again.
import { call, checkKey, failure, payload, ready, type Ctx } from "../lib/azure";

type Input = { key: string; contentBase64?: string; body?: string; contentType?: string };
type Output = { key: string; size: number; etag?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = checkKey(input.key);
  const { bytes, contentType } = payload(input);
  const r = ready(ctx);
  const res = await call(r, "PUT", key, `put ${key}`, { "content-type": contentType, "x-ms-blob-type": "BlockBlob" }, bytes);
  if (res.status !== 201) throw await failure(res, `put ${key}`);
  await res.body?.cancel();
  const etag = res.headers.get("etag") ?? undefined;
  return etag ? { key, size: bytes.byteLength, etag } : { key, size: bytes.byteLength };
}
