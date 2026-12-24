// trello/list-lists@1: Lists a board's lists, left to right.
import { call, type Ctx } from "../lib/client.ts";

type Input = { boardId: string };
type Output = { lists: { id: string; name: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/1/boards/${encodeURIComponent(input.boardId)}/lists`);
  return { lists: data.map((x: any) => ({ id: x.id, name: x.name })) };
}
