// upload-post/get-status@1: Tells how a post went, platform by platform.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { requestId?: string; jobId?: string };
type Output = {
  state: string;
  finished: boolean;
  reference: string | null;
  results: { platform: string; success: boolean; url: string | null; skipped: boolean; message: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.requestId === !input.jobId) throw fail("invalid_input", "give requestId or jobId, one of them");
  const { data } = await call(ctx, "GET", "/api/uploadposts/status", { query: { request_id: input.requestId, job_id: input.jobId } });
  return {
    state: data.status, finished: ["completed", "failed", "rejected", "withdrawn", "expired"].includes(data.status), reference: data.external_id ?? null,
    results: (data.results ?? []).map((r: any) => ({
      platform: r.platform, success: r.success === true, url: r.url ?? r.post_url ?? null, skipped: r.skipped === true, message: r.error ?? r.error_message ?? r.message ?? null,
    })),
  };
}
