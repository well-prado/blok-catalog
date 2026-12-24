// runway/start-video@1: Starts a video from a text, or from a picture that becomes its first frame; get-task
// answers it.
// Runway takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  model: string;
  prompt?: string;
  imageUrl?: string;
  ratio?: string;
  durationSeconds?: number;
  options?: Record<string, unknown>;
};
type Output = { status: "started" | "maybe_started"; taskId?: string; credits?: number | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  if (!input.prompt && !input.imageUrl) throw fail("invalid_input", "give prompt, imageUrl or both");
  const { data } = await call(ctx, "POST", input.imageUrl ? "/v1/image_to_video" : "/v1/text_to_video", {
    json: { ...input.options, model: input.model, promptText: input.prompt, promptImage: input.imageUrl, ratio: input.ratio, duration: input.durationSeconds },
    write: true,
  });
  return { status: "started", taskId: data.id, credits: data.estimatedCost?.credits ?? null };
}
