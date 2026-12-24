// replicate/cancel-run@1: Stops a run; one that has ended stays as it is.
import { call, type Ctx } from "../lib/client.ts";

type Input = { runId: string };
type Output = {
  runId: string;
  state: "running" | "succeeded" | "failed" | "canceled";
  output: unknown;
  error: string | null;
};

const STATES: Record<string, Output["state"]> = { succeeded: "succeeded", failed: "failed", canceled: "canceled", aborted: "canceled" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/predictions/${encodeURIComponent(input.runId)}/cancel`);
  return { runId: data.id, state: STATES[data.status] ?? "running", output: data.output ?? null, error: data.error ?? null };
}
