// trello/get-card@1: Reads a card.
import { call, type Ctx } from "../lib/client.ts";

type Input = { cardId: string };
type Output = {
  id: string;
  name: string;
  description: string;
  listId: string;
  boardId: string;
  due: string | null;
  dueComplete: boolean;
  closed: boolean;
  labels: string[];
  memberIds: string[];
  url: string;
  lastActivity: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data: c } = await call(ctx, "GET", `/1/cards/${encodeURIComponent(input.cardId)}`);
  return {
    id: c.id, name: c.name, description: c.desc ?? "", listId: c.idList, boardId: c.idBoard, due: c.due ?? null, dueComplete: Boolean(c.dueComplete), closed: Boolean(c.closed),
    labels: (c.labels ?? []).map((l: any) => l.name || l.color || ""), memberIds: c.idMembers ?? [], url: c.shortUrl, lastActivity: c.dateLastActivity ?? null,
  };
}
