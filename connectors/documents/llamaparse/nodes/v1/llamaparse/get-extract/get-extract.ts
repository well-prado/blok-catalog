// llamaparse/get-extract@1: Reads an extract job: how it goes, and once it ends the fields it found.
import { call, type Ctx, stateOf, whyOf } from "../lib/client.ts";

type Input = { jobId: string };
type Output = { state: "queued" | "running" | "succeeded" | "failed"; data: unknown; error: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/api/v2/extract/${encodeURIComponent(input.jobId)}`);
  return { state: stateOf(data.status), data: data.extract_result ?? null, error: whyOf(data) };
}
