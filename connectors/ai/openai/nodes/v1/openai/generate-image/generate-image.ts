// openai/generate-image@1: images from a prompt with OpenAI (POST {apiBase}/images/generations). The key comes only
// from the step's `openai` connection. Nothing changes outside the call: a retry only costs other images.
import { type Ctx, fail, MAX_BYTES, post } from "../lib/client.ts";

type Format = "png" | "jpeg" | "webp";
type Input = {
  prompt: string;
  model?: string;
  size?: string;
  quality?: string;
  n?: number;
  format?: Format;
  background?: "auto" | "opaque" | "transparent";
  compression?: number;
};
type Image = { contentBase64: string; contentType: string; revisedPrompt?: string };
type Output = { images: Image[]; usage?: { inputTokens: number; outputTokens: number; totalTokens: number } };

const TIMEOUT_MS = 300_000;
const SIZE = /^(auto|[0-9]{2,4}x[0-9]{2,4})$/;
const TYPES: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };
const TOO_BIG = "the images are over 5 MB together: ask for fewer, smaller or compressed ones (format jpeg or webp)";

function body(input: Input) {
  const model = input.model ?? "gpt-image-2.6-sunburst";
  return {
    model,
    prompt: input.prompt,
    n: input.n ?? 1,
    size: input.size,
    quality: input.quality,
    output_format: input.format,
    background: input.background,
    output_compression: input.compression,
    ...(model.startsWith("dall-e") ? { response_format: "b64_json" } : {}), // GPT image models always answer base64
  };
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!ctx.connections?.openai?.apiKey) throw fail("unauthorized", "the openai connection has no apiKey field");
  if (typeof input.prompt !== "string" || !input.prompt.trim()) throw fail("invalid_input", "prompt is empty");
  const n = input.n ?? 1;
  if (!Number.isInteger(n) || n < 1 || n > 4) throw fail("invalid_input", "n is 1 to 4");
  if (input.size !== undefined && !SIZE.test(input.size)) throw fail("invalid_input", "size is auto or WIDTHxHEIGHT");
  // The JSON is base64 (4/3 of the bytes) plus a little; reading stops past that.
  const res = await post(ctx, "/images/generations", body(input), TIMEOUT_MS, Math.ceil((MAX_BYTES * 4) / 3) + 64 * 1024, TOO_BIG);
  const data = res.data;
  if (!Array.isArray(data) || !data.length || data.some((d: any) => typeof d?.b64_json !== "string"))
    throw fail("upstream_unavailable", "OpenAI answered without base64 images");
  const type = TYPES[res.output_format ?? input.format ?? "png"] ?? `image/${res.output_format}`;
  let total = 0;
  const images = data.map((d: any): Image => {
    total += Math.floor((d.b64_json.length * 3) / 4);
    return { contentBase64: d.b64_json, contentType: type, ...(typeof d.revised_prompt === "string" ? { revisedPrompt: d.revised_prompt } : {}) };
  });
  if (total > MAX_BYTES) throw fail("invalid_input", TOO_BIG);
  const u = res.usage;
  if (!u || typeof u.input_tokens !== "number") return { images };
  const output = u.output_tokens ?? 0;
  return { images, usage: { inputTokens: u.input_tokens, outputTokens: output, totalTokens: u.total_tokens ?? u.input_tokens + output } };
}
