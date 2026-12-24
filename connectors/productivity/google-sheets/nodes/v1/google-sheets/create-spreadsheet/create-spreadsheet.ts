// google-sheets/create-spreadsheet@1: Creates a spreadsheet, with one tab per name given and its header row.
// Google Sheets takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { sheets, type SheetsCtx as Ctx } from "../lib/sheets.ts";

type Input = { title: string; tabs?: { title: string; columns?: string[] }[] };
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const rowData = (columns: string[] = []) => [{ startRow: 0, startColumn: 0, rowData: [{ values: columns.map((c) => ({ userEnteredValue: { stringValue: c } })) }] }];
  const tabs = input.tabs?.map((t) => ({ properties: { title: t.title }, data: t.columns ? rowData(t.columns) : undefined }));
  const body = { properties: { title: input.title }, sheets: tabs };
  const got = await sheets(ctx, "POST", "/v4/spreadsheets", body, "; the spreadsheet may have been created");
  return { status: "created", id: got.spreadsheetId, url: got.spreadsheetUrl };
}
