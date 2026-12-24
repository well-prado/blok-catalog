// mindee/get-extraction@1: Reads what a queued document gave: its fields once processed.
import { call, type Ctx } from "../lib/client.ts";

type Input = { jobId: string };
type Output = {
  status: "processing" | "processed" | "failed";
  fields?: unknown;
  text?: string;
  pages?: number;
  error?: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { job } = (await call(ctx, "GET", `/v2/jobs/${encodeURIComponent(input.jobId)}`, { query: { redirect: false } })).data;
  if (job.status === "Failed") return { status: "failed", error: job.error?.detail ?? "no reason given" };
  if (job.status !== "Processed") return { status: "processing" };
  const result = new URL(job.result_url).pathname; // the path only: the key never leaves for another host
  const { inference } = (await call(ctx, "GET", result)).data;
  const text = inference.result.raw_text?.pages?.map((p: any) => p.content).join("\n\n");
  return { status: "processed", fields: inference.result.fields, ...(text === undefined ? {} : { text }), pages: inference.file?.page_count ?? 0 };
}
