// supadata/get-transcript@1: Gets a video's transcript. A long video answers status processing and a jobId for
// get-transcript-job.
import { call, type Ctx } from "../lib/client.ts";

type Input = { url: string; language?: string; mode?: "native" | "generate" | "auto" };
type Output = {
  status: "done" | "processing";
  jobId?: string;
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
  const { data } = await call(ctx, "GET", "/transcript", { query: { url: input.url, lang: input.language, mode: input.mode } });
  return data.jobId ? { status: "processing", jobId: data.jobId } : { status: "done", ...transcriptOf(data) };
}
