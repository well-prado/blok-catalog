// trello/list-cards@1: Lists the open cards of a board or of one list.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { boardId?: string; listId?: string };
type Output = {
  cards: { id: string; name: string; description: string; listId: string; due: string | null; url: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.boardId === !input.listId) throw fail("invalid_input", "give either boardId or listId");
  const from = input.listId ? `lists/${encodeURIComponent(input.listId)}` : `boards/${encodeURIComponent(input.boardId!)}`;
  const { data } = await call(ctx, "GET", `/1/${from}/cards`);
  return { cards: data.map((c: any) => ({ id: c.id, name: c.name, description: c.desc, listId: c.idList, due: c.due ?? null, url: c.shortUrl })) };
}
