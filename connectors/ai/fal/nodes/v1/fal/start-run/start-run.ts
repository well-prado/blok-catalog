// fal/start-run@1: Puts a model's run in fal's queue; get-run answers its result, or a webhook brings it.
// fal takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = { model: string; input: Record<string, unknown>; webhookUrl?: string };
type Output = { status: "started" | "maybe_started"; runId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const path = input.model.split("/").filter(Boolean).map(encodeURIComponent).join("/");
  const { data } = await call(ctx, "POST", `/${path}`, { query: { fal_webhook: input.webhookUrl }, json: input.input, write: true });
  return { status: "started", runId: data.request_id };
}
