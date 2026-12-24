// dropbox/upload-file@1: Uploads a file of up to 5 MB. Overwriting (the default) makes a repeated upload write the
// same file again.
import { call, type Ctx, arg } from "../lib/client.ts";

type Input = { path: string; contentBase64: string; mode?: "overwrite" | "add" };
type Output = { id: string; path: string; size: number; rev: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/2/files/upload", {
    headers: { ...arg({ path: input.path, mode: input.mode ?? "overwrite" }), "content-type": "application/octet-stream" },
    body: Buffer.from(input.contentBase64, "base64"),
  });
  return { id: data.id, path: data.path_display, size: data.size, rev: data.rev };
}
