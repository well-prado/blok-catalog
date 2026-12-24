// google-sheets/list-tabs@1: Lists a spreadsheet's tabs and their size.
import { sheets, type SheetsCtx as Ctx } from "../lib/sheets.ts";

type Input = { spreadsheetId: string };
type Output = { title: string; url: string; tabs: { id: number; title: string; rows: number; columns: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const fields = "properties.title,spreadsheetUrl,sheets.properties";
  const got = await sheets(ctx, "GET", `/v4/spreadsheets/${encodeURIComponent(input.spreadsheetId)}?fields=${encodeURIComponent(fields)}`);
  const tabs = (got.sheets ?? []).map(({ properties: p }: any) => ({
    id: p.sheetId ?? 0, title: p.title, rows: p.gridProperties?.rowCount ?? 0, columns: p.gridProperties?.columnCount ?? 0,
  }));
  return { title: got.properties?.title ?? "", url: got.spreadsheetUrl ?? "", tabs };
}
