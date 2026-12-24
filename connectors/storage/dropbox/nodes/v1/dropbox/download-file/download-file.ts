// dropbox/download-file@1: Downloads a file of up to 5 MB.
import { call, fail, type Ctx, arg } from "../lib/client.ts";

type Input = { path: string };
type Output = { name: string; size: number; contentBase64: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { bytes, headers } = await call(ctx, "POST", "/2/files/download", { headers: arg({ path: input.path }) });
  if (bytes.length > 5_242_880) throw fail("provider_rejected", `the file has ${bytes.length} bytes; this node answers up to 5 MB`);
  const file = JSON.parse(headers.get("dropbox-api-result") ?? "{}");
  return { name: file.name ?? input.path.split("/").at(-1)!, size: bytes.length, contentBase64: Buffer.from(bytes).toString("base64") };
}
