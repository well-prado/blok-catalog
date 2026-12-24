// whatsapp-cloud/get-media@1: asks for the file's address (it lives 5 minutes), then downloads it with the same
// token.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { mediaId: string };
type Output = { contentBase64: string; mimeType: string; size: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/${encodeURIComponent(input.mediaId)}`);
  if (Number(data.file_size) > 10_485_760) throw fail("invalid_input", "the file is over 10 MB");
  const { bytes } = await call(ctx, "GET", data.url);
  return { contentBase64: Buffer.from(bytes).toString("base64"), mimeType: data.mime_type, size: bytes.length };
}
