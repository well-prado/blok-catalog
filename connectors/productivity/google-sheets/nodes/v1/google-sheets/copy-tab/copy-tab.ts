// google-sheets/copy-tab@1: Copies a tab inside the same spreadsheet, for example a month's template.
// Google Sheets takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { type SheetsCtx as Ctx, tabId, tab, batch } from "../lib/sheets.ts";

type Input = { spreadsheetId: string; sheet: string; newName: string };
type Output = { status: "created" | "maybe_created"; sheetId?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const sourceSheetId = await tabId(ctx, input.spreadsheetId, input.sheet);
  const requests = [{ duplicateSheet: { sourceSheetId, newSheetName: input.newName } }];
  const { replies } = await batch(ctx, input.spreadsheetId, requests, "; the tab may have been copied");
  return { status: "created", sheetId: replies[0].duplicateSheet.properties.sheetId };
}
