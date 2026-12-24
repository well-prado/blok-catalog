// rundeck/run-job@1: Starts a job.
// Rundeck takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx, executionOf } from "../lib/client.ts";

type Input = {
  jobId: string;
  options?: Record<string, unknown>;
  nodeFilter?: string;
  logLevel?: "DEBUG" | "VERBOSE" | "INFO" | "WARN" | "ERROR";
  runAt?: string;
};
type Output = {
  status: "started" | "maybe_started";
  execution?: { id: number; status: string; url: string; project: string; jobId: string | null; startedAt: string | null; endedAt: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const { data } = await call(ctx, "POST", `/api/24/job/${encodeURIComponent(input.jobId)}/run`, {
    json: { options: input.options, filter: input.nodeFilter, loglevel: input.logLevel, runAtTime: input.runAt }, write: true,
  });
  return { status: "started", execution: executionOf(data) };
}
