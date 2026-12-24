// brightdata/start-collection@1: Starts a ready scraper on a list of inputs; get-collection tells when it is done.
// Bright Data takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  datasetId: string;
  inputs: Record<string, unknown>[];
  discoverBy?: string;
  limitPerInput?: number;
  webhookUrl?: string;
};
type Output = { status: "started" | "maybe_started"; collectionId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const { data } = await call(ctx, "POST", "/datasets/v3/trigger", {
    query: {
      dataset_id: input.datasetId, include_errors: true, endpoint: input.webhookUrl,
      ...(input.webhookUrl ? { format: "json", uncompressed_webhook: true } : {}),
      ...(input.discoverBy ? { type: "discover_new", discover_by: input.discoverBy } : {}),
    },
    json: { input: input.inputs, limit_per_input: input.limitPerInput ?? null }, write: true,
  });
  return { status: "started", collectionId: data.snapshot_id };
}
