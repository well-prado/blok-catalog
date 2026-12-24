// postiz/list-posts@1: Lists the posts of a period, and whether each one went out.
import { call, type Ctx } from "../lib/client.ts";

type Input = { from: string; to: string };
type Output = {
  posts: { postId: string; state: "queued" | "published" | "error" | "draft"; at: string; text: string; url: string | null; error: string | null; channelId: string; provider: string }[];
};

const STATES: Record<string, Output["posts"][number]["state"]> = { QUEUE: "queued", PUBLISHED: "published", ERROR: "error", DRAFT: "draft" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/posts", { query: { startDate: input.from, endDate: input.to } });
  return {
    posts: (data.posts ?? []).map((x: any) => ({
      postId: x.id, state: STATES[x.state] ?? "queued", at: x.publishDate, text: x.content ?? "", url: x.releaseURL ?? null, error: x.error ?? null,
      channelId: x.integration?.id ?? "", provider: x.integration?.providerIdentifier ?? "",
    })),
  };
}
