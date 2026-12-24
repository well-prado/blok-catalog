// msgraph/list-channel-messages@1: Lists a Teams channel's posts, the last active first.
import { graph, type GraphCtx as Ctx, nextPage, pageOr } from "../lib/client.ts";

type Input = { teamId: string; channelId: string; limit?: number; cursor?: string };
type Output = {
  messages: { id: string; from: string | null; text: string; createdAt: string; url: string | null; replies: number }[];
  cursor: string | null;
};

const messageOf = (m: any) => ({
  id: m.id, from: m.from?.user?.displayName ?? m.from?.application?.displayName ?? null, createdAt: m.createdDateTime ?? "", url: m.webUrl ?? null,
  text: String(m.body?.content ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), replies: m.replies?.length ?? 0,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const first = `/v1.0/teams/${encodeURIComponent(input.teamId)}/channels/${encodeURIComponent(input.channelId)}/messages?$top=${input.limit ?? 20}&$expand=replies`;
  const { body } = await graph(ctx, "GET", pageOr(input.cursor, first));
  return { messages: body.value.filter((m: any) => m.messageType === "message").map(messageOf), cursor: nextPage(body) };
}
