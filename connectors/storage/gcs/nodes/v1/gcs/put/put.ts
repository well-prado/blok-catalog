// gcs/put@1: uploads an object into the connection's bucket (JSON API, uploadType=media), from text (body) or base64
// (contentBase64), 5 MB at most. Writing the same bytes to the same name again leaves the same object, so a replayed
// step simply writes again.
import { call, checkKey, failure, payload, ready, type Ctx } from "../lib/gcs";

type Input = { key: string; contentBase64?: string; body?: string; contentType?: string };
type Output = { key: string; size: number; etag?: string; generation?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = checkKey(input.key);
  const { bytes, contentType } = payload(input);
  const r = ready(ctx);
  const url = `${r.base}/upload/storage/v1/b/${encodeURIComponent(r.bucket)}/o?uploadType=media&name=${encodeURIComponent(key)}`;
  const res = await call(r, url, { method: "POST", headers: { "content-type": contentType }, body: bytes }, `put ${key}`);
  if (!res.ok) throw await failure(res, `put ${key}`);
  const json: any = await res.json().catch(() => ({}));
  const out: Output = { key, size: bytes.byteLength };
  if (typeof json?.etag === "string") out.etag = json.etag;
  if (json?.generation !== undefined) out.generation = String(json.generation);
  return out;
}
