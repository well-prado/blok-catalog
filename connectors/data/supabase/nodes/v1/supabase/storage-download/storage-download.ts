// supabase/storage-download@1: Downloads a file, 10 MB at most.
import { call, fail, type Ctx, objectPath } from "../lib/client.ts";

type Input = { bucket: string; path: string };
type Output = { contentBase64: string; contentType: string; size: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { bytes, headers } = await call(ctx, "GET", `/storage/v1/object/${objectPath(input)}`);
  if (bytes.length > 10_485_760) throw fail("invalid_input", "the file is over 10 MB: use storage-signed-url");
  return { contentBase64: Buffer.from(bytes).toString("base64"), contentType: headers.get("content-type") ?? "application/octet-stream", size: bytes.length };
}
