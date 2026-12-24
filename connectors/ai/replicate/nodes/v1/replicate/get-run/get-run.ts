// replicate/get-run@1: Reads a run: whether it ended, and what the model made.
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
  const { data } = await call(ctx, "GET", `/predictions/${encodeURIComponent(input.runId)}`);
  return { runId: data.id, state: STATES[data.status] ?? "running", output: data.output ?? null, error: data.error ?? null };
}
