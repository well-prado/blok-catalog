// runway/start-image@1: Starts an image from a text, with reference pictures if given; get-task answers it.
// Runway takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  model: string;
  prompt: string;
  ratio?: string;
  referenceImageUrls?: string[];
  options?: Record<string, unknown>;
};
type Output = { status: "started" | "maybe_started"; taskId?: string; credits?: number | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const { data } = await call(ctx, "POST", "/v1/text_to_image", {
    json: { ...input.options, model: input.model, promptText: input.prompt, ratio: input.ratio, referenceImages: input.referenceImageUrls?.map((uri) => ({ uri })) },
    write: true,
  });
  return { status: "started", taskId: data.id, credits: data.estimatedCost?.credits ?? null };
}
