// wordpress/upload-media@1: Uploads a file to the media library.
// WordPress takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { fileName: string; contentType: string; contentBase64: string; altText?: string };
type Output = { status: "created" | "maybe_created"; id?: number; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  // A form, not the raw bytes: WordPress reads a raw body's name only from filename="...", where a header can't carry UTF-8.
  const form = new FormData();
  if (input.altText !== undefined) form.set("alt_text", input.altText);
  form.set("file", new Blob([Buffer.from(input.contentBase64, "base64")], { type: input.contentType }), input.fileName);
  const { data } = await call(ctx, "POST", "/wp-json/wp/v2/media", { body: form, write: true });
  return { status: "created", id: data.id, url: data.source_url };
}
