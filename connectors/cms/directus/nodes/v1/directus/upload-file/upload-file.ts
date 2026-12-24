// directus/upload-file@1: Uploads a file to the project's library.
// Directus takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { filename: string; contentBase64: string; contentType: string; title?: string; folder?: string };
type Output = { status: "created" | "maybe_created"; fileId?: string; size?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const form = new FormData();
  // The file goes last: Directus gives it the fields that came before.
  if (input.title) form.append("title", input.title);
  if (input.folder) form.append("folder", input.folder);
  form.append("file", new Blob([Buffer.from(input.contentBase64, "base64")], { type: input.contentType }), input.filename);
  const { data } = await call(ctx, "POST", "/files", { body: form, write: true });
  return { status: "created", fileId: data.data.id, size: Number(data.data.filesize) };
}
