// line/download-content@1: Downloads the image, video, audio or file a user sent, 10 MB at most.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { messageId: string };
type Output = { contentType: string; size: number; contentBase64: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { status, headers, bytes } = await call(ctx, "GET", `/v2/bot/message/${encodeURIComponent(input.messageId)}/content`);
  if (status === 202) throw fail("upstream_unavailable", "LINE is still preparing the file");
  if (bytes.length > 10 * 1024 * 1024) throw fail("invalid_input", `the file has ${bytes.length} bytes; 10 MB at most`);
  return { contentType: headers.get("content-type") ?? "application/octet-stream", size: bytes.length, contentBase64: Buffer.from(bytes).toString("base64") };
}
