// replicate/start-run@1: Runs a model, waiting up to 60 seconds for its result if asked; get-run or a webhook
// brings a longer one.
// Replicate takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  model: string;
  input: Record<string, unknown>;
  waitSeconds?: number;
  maxSeconds?: number;
  webhookUrl?: string;
};
type Output = {
  status: "started" | "maybe_started";
  runId?: string;
  state?: "running" | "succeeded" | "failed" | "canceled";
  output?: unknown;
  error?: string | null;
};

const STATES: Record<string, NonNullable<Output["state"]>> = { succeeded: "succeeded", failed: "failed", canceled: "canceled", aborted: "canceled" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const headers: Record<string, string> = {};
  if (input.waitSeconds) headers.prefer = `wait=${input.waitSeconds}`;
  if (input.maxSeconds) headers["cancel-after"] = `${input.maxSeconds}s`;
  const { data } = await call(ctx, "POST", "/predictions", {
    json: { version: input.model, input: input.input, webhook: input.webhookUrl, webhook_events_filter: input.webhookUrl && ["completed"] },
    headers, write: true,
  });
  return { status: "started", runId: data.id, state: STATES[data.status] ?? "running", output: data.output ?? null, error: data.error ?? null };
}
