// monday/list-items@1: Lists a board's items with their column values, a page at a time (items_page,
// next_items_page).
import { fail, type Ctx, graphql } from "../lib/client.ts";

type Input = { boardId?: string; cursor?: string; limit?: number };
type Output = {
  items: { id: string; name: string; groupId: string | null; columns: { id: string; text: string | null; value: string | null }[] }[];
  cursor: string | null;
};

const ITEMS = "cursor items { id name group { id } column_values { id text value } }";

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.boardId && !input.cursor) throw fail("invalid_input", "give boardId, or the previous answer's cursor");
  const limit = input.limit ?? 100;
  const data = input.cursor
    ? await graphql(ctx, `query ($cursor: String!, $limit: Int!) { next_items_page(cursor: $cursor, limit: $limit) { ${ITEMS} } }`, { cursor: input.cursor, limit })
    : await graphql(ctx, `query ($board: ID!, $limit: Int!) { boards(ids: [$board]) { items_page(limit: $limit) { ${ITEMS} } } }`, { board: input.boardId, limit });
  if (!input.cursor && !data.boards?.length) throw fail("not_found", `no board ${input.boardId}`);
  const page = input.cursor ? data.next_items_page : data.boards[0].items_page;
  const items = page.items.map((x: any) => ({ id: x.id, name: x.name, groupId: x.group?.id ?? null, columns: x.column_values }));
  return { items, cursor: page.cursor ?? null };
}
