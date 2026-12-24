// evolution-api/download-media@1: Downloads the file of a message the server keeps, 10 MB at most.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { instance: string; messageId: string };
type Output = { fileName: string | null; contentType: string; contentBase64: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/chat/getBase64FromMediaMessage/${encodeURIComponent(input.instance)}`, {
    json: { message: { key: { id: input.messageId } }, convertToMp4: false },
  });
  if (data.base64.length > 13_981_016) throw fail("invalid_input", "the file has more than 10 MB");
  return { fileName: data.fileName ?? null, contentType: data.mimetype ?? "application/octet-stream", contentBase64: data.base64 };
}
