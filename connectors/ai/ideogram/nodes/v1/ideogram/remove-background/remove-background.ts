// ideogram/remove-background@1: Starts taking the background off a picture; get-generation answers the PNG.
// Ideogram takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = { contentBase64: string };
type Output = { status: "started" | "maybe_started"; generationId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const body = new FormData();
  const image = Buffer.from(input.contentBase64.replace(/^data:[^,]*,/, ""), "base64");
  body.set("image", new Blob([image]), "image");
  body.set("async", "true");
  const { data } = await call(ctx, "POST", "/image/remove-background/ideogram-1", { body, write: true });
  return { status: "started", generationId: data.generation_id };
}
