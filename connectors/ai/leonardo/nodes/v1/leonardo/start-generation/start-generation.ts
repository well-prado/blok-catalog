// leonardo/start-generation@1: Starts images, a video or audio with a model; get-generation answers the files.
// Leonardo.Ai takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  model: string;
  prompt: string;
  width?: number;
  height?: number;
  quantity?: number;
  parameters?: Record<string, unknown>;
  public?: boolean;
};
type Output = { status: "started" | "maybe_started"; generationId?: string; costUsd?: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const { data } = await call(ctx, "POST", "/v2/generations", {
    json: {
      model: input.model, public: input.public ?? false,
      parameters: { ...input.parameters, prompt: input.prompt, width: input.width, height: input.height, quantity: input.quantity },
    },
    write: true,
  });
  const cost = data.generate.cost;
  return { status: "started", generationId: data.generate.generationId, costUsd: cost?.unit === "DOLLARS" ? String(cost.amount) : null };
}
