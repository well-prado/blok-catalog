// ideogram/remix-image@1: Starts new images from a picture and a prompt; get-generation answers them.
// Ideogram takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  contentBase64: string;
  prompt: string;
  weight?: number;
  count?: number;
  aspectRatio?: string;
  avoid?: string;
};
type Output = { status: "started" | "maybe_started"; generationId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const body = new FormData();
  const image = Buffer.from(input.contentBase64.replace(/^data:[^,]*,/, ""), "base64");
  body.set("image", new Blob([image]), "image");
  const fields = {
    prompt: input.prompt, image_weight: input.weight, num_images: input.count, aspect_ratio: input.aspectRatio, negative_prompt: input.avoid, async: true,
  };
  for (const [name, value] of Object.entries(fields)) if (value !== undefined) body.set(name, String(value));
  const { data } = await call(ctx, "POST", "/image/remix/auto", { body, write: true });
  return { status: "started", generationId: data.generation_id };
}
