// azure-blob/get@1: downloads a blob of the connection's container as base64 (Get Blob), 5 MB at most: a bigger blob
// answers azure_blob_too_large without being read (hand it out with azure-blob/presign@1 instead).
import { call, checkKey, fail, failure, MAX_BYTES, ready, type Ctx } from "../lib/azure";

type Input = { key: string };
type Output = { key: string; contentBase64: string; contentType?: string; size: number; etag?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = checkKey(input.key);
  const r = ready(ctx);
  const res = await call(r, "GET", key, `get ${key}`);
  if (res.status !== 200) throw await failure(res, `get ${key}`);
  const length = Number(res.headers.get("content-length") ?? NaN);
  if (length > MAX_BYTES) {
    await res.body?.cancel();
    throw fail("azure_blob_too_large", `${key} is ${length} bytes; get reads at most ${MAX_BYTES} (use presign)`);
  }
  let bytes: Buffer;
  try {
    bytes = Buffer.from(await res.arrayBuffer());
  } catch (e: any) {
    throw fail(e?.name === "TimeoutError" ? "timeout" : "upstream_unavailable", `Azure Blob Storage broke off get ${key}`);
  }
  if (bytes.byteLength > MAX_BYTES) throw fail("azure_blob_too_large", `${key} is over ${MAX_BYTES} bytes (use presign)`);
  const out: Output = { key, contentBase64: bytes.toString("base64"), size: bytes.byteLength };
  const type = res.headers.get("content-type");
  if (type) out.contentType = type;
  const etag = res.headers.get("etag");
  if (etag) out.etag = etag;
  return out;
}
