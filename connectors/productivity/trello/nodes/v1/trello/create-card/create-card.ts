// trello/create-card@1: Creates a card in a list.
// Trello takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  listId: string;
  name: string;
  description?: string;
  due?: string;
  labelIds?: string[];
  memberIds?: string[];
  position?: "top" | "bottom";
};
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/1/cards", {
    json: {
      idList: input.listId, name: input.name, desc: input.description, due: input.due,
      idLabels: input.labelIds, idMembers: input.memberIds, pos: input.position,
    },
    write: true,
  });
  return { status: "created", id: data.id, url: data.shortUrl };
}
