// blotato/list-scheduled@1: Lists the posts still to go out, the soonest first.
import { call, type Ctx } from "../lib/client.ts";

type Input = { limit?: number; cursor?: string };
type Output = {
  posts: { scheduleId: string; at: string; accountId: string; platform: string; text: string }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/schedules", { query: { limit: input.limit, cursor: input.cursor } });
  return {
    posts: (data.items ?? []).map((x: any) => ({
      scheduleId: x.id, at: x.scheduledAt, accountId: String(x.account?.id ?? x.draft?.accountId ?? ""), platform: x.draft?.content?.platform ?? "", text: x.draft?.content?.text ?? "",
    })),
    nextCursor: data.cursor ?? null,
  };
}
