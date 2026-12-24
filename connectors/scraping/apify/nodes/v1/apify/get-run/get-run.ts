// apify/get-run@1: Reads a run: whether it ended and how, and where its results are.
import { call, type Ctx } from "../lib/client.ts";

type Input = { runId: string; waitSeconds?: number };
type Output = {
  runId: string;
  state: "running" | "succeeded" | "failed" | "timed_out" | "aborted";
  message: string | null;
  datasetId: string;
  storeId: string;
  costUsd: number | null;
};

const STATES: Record<string, Output["state"]> = { SUCCEEDED: "succeeded", FAILED: "failed", "TIMED-OUT": "timed_out", ABORTED: "aborted" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data: { data } } = await call(ctx, "GET", `/actor-runs/${encodeURIComponent(input.runId)}`, { query: { waitForFinish: input.waitSeconds } });
  return {
    runId: data.id, state: STATES[data.status] ?? "running", message: data.statusMessage ?? null,
    datasetId: data.defaultDatasetId, storeId: data.defaultKeyValueStoreId, costUsd: data.usageTotalUsd ?? null,
  };
}
