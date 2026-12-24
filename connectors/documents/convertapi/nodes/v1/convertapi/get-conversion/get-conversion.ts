// convertapi/get-conversion@1: Reads a conversion start-conversion began, for 3 hours after it ends.
import { call, type Ctx, filesOf } from "../lib/client.ts";

type Input = { jobId: string };
type Output = {
  state: "running" | "succeeded" | "failed";
  files: { filename: string; size: number; url: string | null; contentBase64: string | null }[];
  error: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    const { status, data } = await call(ctx, "GET", `/async/job/${encodeURIComponent(input.jobId)}`);
    return status === 202 ? { state: "running", files: [], error: null } : { state: "succeeded", files: filesOf(data), error: null };
  } catch (e: any) {
    // The job keeps the refusal its conversion ended with: it is the job's, not this request's.
    // An id that is no id gets a bare 400.
    if ((e.code !== "provider_rejected" && e.code !== "invalid_input") || e.message === "HTTP 400") throw e;
    return { state: "failed", files: [], error: e.message };
  }
}
