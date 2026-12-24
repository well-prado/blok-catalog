// blotato/get-post@1: Tells whether a post went out, and where it is.
import { call, type Ctx } from "../lib/client.ts";

type Input = { postId: string };
type Output = {
  postId: string;
  state: "in_progress" | "scheduled" | "published" | "failed";
  url: string | null;
  scheduledAt: string | null;
  error: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/posts/${encodeURIComponent(input.postId)}`);
  const state = ["scheduled", "published", "failed"].includes(data.status) ? data.status : "in_progress";
  return { postId: data.postSubmissionId, state, url: data.publicUrl ?? null, scheduledAt: data.scheduledTime ?? null, error: data.errorMessage ?? null };
}
