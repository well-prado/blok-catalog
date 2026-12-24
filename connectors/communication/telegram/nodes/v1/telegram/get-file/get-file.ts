// telegram/get-file@1: Downloads a file someone sent the bot, up to 5 MB.
import { call, connection, fail, type Ctx } from "../lib/client.ts";

type Input = { fileId: string };
type Output = { filename: string; size: number; contentBase64: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/getFile", { json: { file_id: input.fileId } });
  const path: string = data.result.file_path ?? "";
  const { bytes } = await call(ctx, "GET", `/file/bot${connection(ctx).token}/${path}`);
  if (bytes.length > 5_242_880) throw fail("provider_rejected", `the file has ${bytes.length} bytes; this node answers up to 5 MB`);
  return { filename: path.split("/").at(-1)!, size: bytes.length, contentBase64: Buffer.from(bytes).toString("base64") };
}
