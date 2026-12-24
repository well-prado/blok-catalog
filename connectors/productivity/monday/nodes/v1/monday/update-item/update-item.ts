// monday/update-item@1: Changes an item's column values (change_multiple_column_values). Repeating it writes the
// same values again.
import { type Ctx, graphql } from "../lib/client.ts";

type Input = { boardId: string; itemId: string; columnValues: Record<string, unknown>; createLabels?: boolean };
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = await graphql(
    ctx,
    `mutation ($board: ID!, $item: ID!, $values: JSON!, $labels: Boolean) {
      change_multiple_column_values(board_id: $board, item_id: $item, column_values: $values, create_labels_if_missing: $labels) { id }
    }`,
    { board: input.boardId, item: input.itemId, values: JSON.stringify(input.columnValues), labels: input.createLabels },
    true,
  );
  return { id: data.change_multiple_column_values.id };
}
