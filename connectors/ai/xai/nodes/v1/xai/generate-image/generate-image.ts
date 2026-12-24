// xai/generate-image@1: The keyless repeat of a step makes, and is charged for, other images.
import { call, type Ctx } from "../lib/client.ts";

type Input = { model: string; prompt: string; count?: number; aspectRatio?: string };
type Output = { images: { url: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/images/generations", {
    json: { model: input.model, prompt: input.prompt, n: input.count, aspect_ratio: input.aspectRatio, response_format: "url" },
  });
  return { images: data.data.map((x: any) => ({ url: x.url })) };
}
