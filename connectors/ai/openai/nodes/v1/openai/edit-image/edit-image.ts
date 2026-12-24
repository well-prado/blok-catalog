// openai/edit-image@1: Changes an image, or makes one out of several, as a prompt says.
import { fail, type Ctx, postForm, decodeBase64, MAX_BYTES } from "../lib/client.ts";

type Input = {
  prompt: string;
  images: { contentBase64: string; contentType?: string }[];
  maskBase64?: string;
  model?: string;
  size?: string;
  quality?: "auto" | "low" | "medium" | "high";
  format?: "png" | "jpeg" | "webp";
  background?: "auto" | "opaque" | "transparent";
};
type Output = { contentBase64: string; contentType: string; usage: { inputTokens: number; outputTokens: number } };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const form = new FormData();
  form.set("model", input.model ?? "gpt-image-2.6-sunburst");
  form.set("prompt", input.prompt);
  input.images.forEach((x, at) => {
    const type = x.contentType ?? "image/png";
    form.append("image[]", new Blob([new Uint8Array(decodeBase64(x.contentBase64, `images[${at}].contentBase64`))], { type }), `${at}.${type.split("/")[1]}`);
  });
  if (input.maskBase64) form.set("mask", new Blob([new Uint8Array(decodeBase64(input.maskBase64, "maskBase64"))], { type: "image/png" }), "mask.png");
  const options = { size: input.size, quality: input.quality, output_format: input.format, background: input.background };
  for (const [k, v] of Object.entries(options)) if (v !== undefined) form.set(k, v);
  const res = await postForm(ctx, "/images/edits", form, 300_000);
  const contentBase64 = res.data?.[0]?.b64_json;
  if (typeof contentBase64 !== "string") throw fail("upstream_unavailable", "OpenAI answered without a base64 image");
  if ((contentBase64.length * 3) / 4 > MAX_BYTES) throw fail("invalid_input", "the image is over 5 MB: ask for a smaller one, or format jpeg or webp");
  const contentType = `image/${res.output_format ?? input.format ?? "png"}`;
  return { contentBase64, contentType, usage: { inputTokens: res.usage?.input_tokens ?? 0, outputTokens: res.usage?.output_tokens ?? 0 } };
}
