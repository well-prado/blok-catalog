// blotato/upload-media@1: Uploads a photo or video, 10 MB at most, and answers the address publish-post takes. A
// file with a public address needs no upload.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { filename: string; contentType: string; contentBase64: string };
type Output = { url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const bytes = Buffer.from(input.contentBase64.replace(/^data:[^,]*,/, ""), "base64");
  if (!bytes.length) throw fail("invalid_input", "contentBase64 holds no bytes");
  const { data } = await call(ctx, "POST", "/media/uploads", { json: { filename: input.filename } });
  // The address is signed for this one file, on Blotato's storage: the API key stays out of it.
  const put = await fetch(data.presignedUrl, {
    method: "PUT", headers: { "content-type": input.contentType }, body: bytes, signal: AbortSignal.timeout(60_000),
  }).catch(() => null);
  if (!put?.ok) throw fail("upstream_unavailable", `Blotato's storage did not take the file (${put ? `HTTP ${put.status}` : "no answer"})`);
  return { url: data.publicUrl };
}
