// google-sheets/delete-tab@1: Deletes a tab with all it holds.
import { type SheetsCtx as Ctx, tabId, tab, batch } from "../lib/sheets.ts";

type Input = { spreadsheetId: string; sheet: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  let sheetId: number;
  try {
    sheetId = await tabId(ctx, input.spreadsheetId, input.sheet);
  } catch (e: any) {
    if (e?.code === "not_found" && e.message.startsWith("no tab")) return { deleted: false };
    throw e;
  }
  await batch(ctx, input.spreadsheetId, [{ deleteSheet: { sheetId } }]);
  return { deleted: true };
}
