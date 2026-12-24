// nextcloud/upload-file@1: Writes a file, over the one that was there. Repeating it writes the same bytes again.
import { call, fail, type Ctx, davPath } from "../lib/client.ts";

type Input = { path: string; contentBase64?: string; text?: string; contentType?: string; createFolders?: boolean };
type Output = { path: string; bytes: number; etag: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((input.text === undefined) === (input.contentBase64 === undefined)) throw fail("invalid_input", "give either contentBase64 or text");
  const body = input.text === undefined ? Buffer.from(input.contentBase64!, "base64") : Buffer.from(input.text, "utf8");
  const { headers } = await call(ctx, "PUT", davPath(ctx, input.path), {
    body,
    headers: { "content-type": input.contentType ?? "application/octet-stream", ...(input.createFolders ? { "x-nc-webdav-auto-mkcol": "1" } : {}) },
  });
  return { path: input.path, bytes: body.length, etag: headers.get("etag") };
}
