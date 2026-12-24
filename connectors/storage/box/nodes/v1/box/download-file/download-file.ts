// box/download-file@1: Reads a file of at most 5 MB.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { id: string };
type Output = { contentBase64: string; bytes: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { bytes } = await call(ctx, "GET", `/2.0/files/${encodeURIComponent(input.id)}/content`);
  if (bytes.length > 5 * 1024 * 1024) throw fail("box_too_large", `the file has ${bytes.length} bytes, over the 5 MB a node may answer`);
  return { contentBase64: Buffer.from(bytes).toString("base64"), bytes: bytes.length };
}
