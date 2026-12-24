// bluesky/list-notifications@1: Lists what others did with the account: replies, mentions, quotes, likes, new
// followers.
import { call, type Ctx } from "../lib/client.ts";

type Input = { reasons?: string[]; limit?: number; cursor?: string };
type Output = {
  notifications: { uri: string; reason: string; author: string; text: string | null; about: string | null; at: string; read: boolean }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/xrpc/app.bsky.notification.listNotifications", {
    query: { reasons: input.reasons, limit: input.limit, cursor: input.cursor },
  });
  return {
    notifications: (data.notifications ?? []).map((x: any) => ({
      uri: x.uri, reason: x.reason, author: x.author.handle, text: x.record?.text ?? null, about: x.reasonSubject ?? null, at: x.indexedAt, read: x.isRead === true,
    })),
    nextCursor: data.cursor ?? null,
  };
}
