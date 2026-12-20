// gcs/get@1: downloads an object of the connection's bucket as base64 (JSON API, alt=media), 5 MB at most: a bigger
// object answers gcs_too_large without being read (hand it out with gcs/presign@1 instead).
import { call, checkKey, fail, failure, MAX_BYTES, ready, type Ctx } from "../lib/gcs";

type Input = { key: string };
type Output = { key: string; contentBase64: string; contentType?: string; size: number; generation?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = checkKey(input.key);
  const r = ready(ctx);
  const url = `${r.base}/storage/v1/b/${encodeURIComponent(r.bucket)}/o/${encodeURIComponent(key)}?alt=media`;
  const res = await call(r, url, { method: "GET" }, `get ${key}`);
  if (!res.ok) throw await failure(res, `get ${key}`);
  const length = Number(res.headers.get("x-goog-stored-content-length") ?? res.headers.get("content-length") ?? NaN);
  if (length > MAX_BYTES) {
    await res.body?.cancel();
    throw fail("gcs_too_large", `${key} is ${length} bytes; get reads at most ${MAX_BYTES} (use presign)`);
  }
  let bytes: Buffer;
  try {
    bytes = Buffer.from(await res.arrayBuffer());
  } catch (e: any) {
    throw fail(e?.name === "TimeoutError" ? "timeout" : "upstream_unavailable", `Google Cloud Storage broke off get ${key}`);
  }
  if (bytes.byteLength > MAX_BYTES) throw fail("gcs_too_large", `${key} is over ${MAX_BYTES} bytes (use presign)`);
  const out: Output = { key, contentBase64: bytes.toString("base64"), size: bytes.byteLength };
  const type = res.headers.get("content-type");
  if (type) out.contentType = type;
  const generation = res.headers.get("x-goog-generation");
  if (generation) out.generation = generation;
  return out;
}
