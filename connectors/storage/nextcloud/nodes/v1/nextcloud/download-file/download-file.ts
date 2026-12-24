// nextcloud/download-file@1: Reads a file of at most 5 MB.
import { call, fail, type Ctx, davPath } from "../lib/client.ts";

type Input = { path: string };
type Output = { contentBase64: string; contentType: string; bytes: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { bytes, headers } = await call(ctx, "GET", davPath(ctx, input.path));
  if (bytes.length > 5 * 1024 * 1024) throw fail("nextcloud_too_large", `${input.path} has ${bytes.length} bytes, over the 5 MB a node may answer`);
  return { contentBase64: Buffer.from(bytes).toString("base64"), contentType: headers.get("content-type") ?? "application/octet-stream", bytes: bytes.length };
}
