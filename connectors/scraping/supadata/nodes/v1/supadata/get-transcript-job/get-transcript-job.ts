// supadata/get-transcript-job@1: Reads a transcript that was still being made.
import { call, type Ctx } from "../lib/client.ts";

type Input = { jobId: string };
type Output = {
  status: "done" | "processing" | "failed";
  error?: string;
  language?: string | null;
  text?: string;
  segments?: { text: string; startMs: number; ms: number }[];
};

const transcriptOf = (d: any) => {
  const list: any[] = Array.isArray(d.content) ? d.content : [];
  return {
    language: d.lang ?? null, text: Array.isArray(d.content) ? list.map((x) => x.text).join(" ") : d.content ?? "",
    segments: list.map((x) => ({ text: x.text, startMs: x.offset, ms: x.duration })),
  };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/transcript/${encodeURIComponent(input.jobId)}`);
  if (data.status === "failed") return { status: "failed", error: data.error?.details ?? data.error?.message ?? "failed" };
  return data.status === "completed" ? { status: "done", ...transcriptOf(data) } : { status: "processing" };
}
