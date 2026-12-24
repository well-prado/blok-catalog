// runway/get-task@1: Tells how far a video or image is, and where its files are when it ends.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string };
type Output = {
  taskId: string;
  state: "running" | "succeeded" | "failed" | "canceled";
  progress: number | null;
  files: string[];
  error: string | null;
  errorCode: string | null;
};

const STATES: Record<string, Output["state"]> = { SUCCEEDED: "succeeded", FAILED: "failed", CANCELLED: "canceled" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v1/tasks/${encodeURIComponent(input.taskId)}`);
  return {
    taskId: data.id, state: STATES[data.status] ?? "running", progress: data.progress ?? null, files: data.output ?? [], error: data.failure ?? null, errorCode: data.failureCode ?? null,
  };
}
