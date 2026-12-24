// apify/run-actor@1: Starts an Actor and waits for it up to 60 seconds; a longer run goes on, and get-run or a
// webhook tells when it ends.
// Apify takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  actor: string;
  input?: Record<string, unknown>;
  waitSeconds?: number;
  maxItems?: number;
  maxCostUsd?: number;
  timeoutSeconds?: number;
  memoryMb?: number;
  build?: string;
  webhookUrl?: string;
};
type Output = {
  status: "started" | "maybe_started";
  runId?: string;
  state?: "running" | "succeeded" | "failed" | "timed_out" | "aborted";
  message?: string | null;
  datasetId?: string;
  storeId?: string;
  costUsd?: number | null;
};

const STATES: Record<string, NonNullable<Output["state"]>> = { SUCCEEDED: "succeeded", FAILED: "failed", "TIMED-OUT": "timed_out", ABORTED: "aborted" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const ended = ["ACTOR.RUN.SUCCEEDED", "ACTOR.RUN.FAILED", "ACTOR.RUN.TIMED_OUT", "ACTOR.RUN.ABORTED"];
  const webhooks = input.webhookUrl && Buffer.from(JSON.stringify([{ eventTypes: ended, requestUrl: input.webhookUrl }])).toString("base64");
  const { data: { data } } = await call(ctx, "POST", `/actors/${encodeURIComponent(input.actor.replace("/", "~"))}/runs`, {
    query: {
      waitForFinish: input.waitSeconds, maxItems: input.maxItems, maxTotalChargeUsd: input.maxCostUsd,
      timeout: input.timeoutSeconds, memory: input.memoryMb, build: input.build, webhooks,
    },
    json: input.input ?? {}, write: true,
  });
  return {
    status: "started", runId: data.id, state: STATES[data.status] ?? "running", message: data.statusMessage ?? null,
    datasetId: data.defaultDatasetId, storeId: data.defaultKeyValueStoreId, costUsd: data.usageTotalUsd ?? null,
  };
}
