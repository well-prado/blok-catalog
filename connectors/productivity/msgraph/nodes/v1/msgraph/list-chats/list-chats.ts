// msgraph/list-chats@1: Lists a person's Teams chats, with who is in them.
import { graph, mailbox, type GraphCtx as Ctx, nextPage, pageOr } from "../lib/client.ts";

type Input = { user?: string; limit?: number; cursor?: string };
type Output = {
  chats: { id: string; type: string; topic: string | null; members: string[] }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { body } = await graph(ctx, "GET", pageOr(input.cursor, `${mailbox(ctx, input.user)}/chats?$top=${input.limit ?? 20}&$expand=members`));
  const chats = body.value.map((c: any) => ({ id: c.id, type: c.chatType ?? "", topic: c.topic ?? null, members: (c.members ?? []).map((m: any) => m.displayName ?? "") }));
  return { chats, cursor: nextPage(body) };
}
