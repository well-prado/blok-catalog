// trello/update-card@1: Changes a card, moves it to another list, or archives it. Repeating it writes the same
// values again.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  cardId: string;
  name?: string;
  description?: string;
  listId?: string;
  due?: string;
  archived?: boolean;
};
type Output = { id: string; listId: string; archived: boolean; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/1/cards/${encodeURIComponent(input.cardId)}`, {
    json: { name: input.name, desc: input.description, idList: input.listId, due: input.due, closed: input.archived },
  });
  return { id: data.id, listId: data.idList, archived: data.closed === true, url: data.shortUrl };
}
