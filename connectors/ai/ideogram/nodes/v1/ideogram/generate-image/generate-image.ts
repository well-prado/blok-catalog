// ideogram/generate-image@1: Starts images from a prompt; get-generation answers them.
// Ideogram takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  prompt: string;
  count?: number;
  aspectRatio?: string;
  size?: "1k" | "2k" | "4k";
  style?: "auto" | "general" | "realistic" | "design" | "fiction";
  avoid?: string;
  rewritePrompt?: "auto" | "on" | "off";
  seed?: number;
};
type Output = { status: "started" | "maybe_started"; generationId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const body = new FormData();
  const fields = {
    prompt: input.prompt, num_images: input.count, aspect_ratio: input.aspectRatio, resolution_tier: input.size, style_type: input.style,
    negative_prompt: input.avoid, magic_prompt: input.rewritePrompt, seed: input.seed, async: true,
  };
  for (const [name, value] of Object.entries(fields)) if (value !== undefined) body.set(name, String(value));
  const { data } = await call(ctx, "POST", "/image/generate/auto", { body, write: true });
  return { status: "started", generationId: data.generation_id };
}
