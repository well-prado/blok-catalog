// monday/create-item@1: Creates an item on a board (create_item), idempotent for 30 minutes on the step's key.
import { type Ctx, graphql } from "../lib/client.ts";

type Input = {
  boardId: string;
  name: string;
  groupId?: string;
  columnValues?: Record<string, unknown>;
  createLabels?: boolean;
};
type Output = { id: string; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = await graphql(
    ctx,
    `mutation ($board: ID!, $group: String, $name: String!, $values: JSON, $labels: Boolean) {
      create_item(board_id: $board, group_id: $group, item_name: $name, column_values: $values, create_labels_if_missing: $labels) { id url }
    }`,
    {
      board: input.boardId, group: input.groupId, name: input.name, labels: input.createLabels,
      values: input.columnValues && JSON.stringify(input.columnValues),
    },
    true,
  );
  return { id: data.create_item.id, url: data.create_item.url };
}
