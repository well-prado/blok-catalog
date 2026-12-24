// google-sheets/delete-rows@1: Deletes rows of a tab; those below move up.
import { type SheetsCtx as Ctx, tabId, batch } from "../lib/sheets.ts";

type Input = { spreadsheetId: string; sheet: string; firstRow: number; count?: number };
type Output = { status: "deleted" | "maybe_deleted" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_deleted" };
  const sheetId = await tabId(ctx, input.spreadsheetId, input.sheet);
  const startIndex = input.firstRow - 1;
  const range = { sheetId, dimension: "ROWS", startIndex, endIndex: startIndex + (input.count ?? 1) };
  await batch(ctx, input.spreadsheetId, [{ deleteDimension: { range } }], "; the rows may have been deleted");
  return { status: "deleted" };
}
