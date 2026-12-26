// google-sheets/list-new-rows@1: Lists the rows added below the last one seen, by the names in row 1, for a
// workflow that runs on a schedule.
import { sheets, type SheetsCtx as Ctx, tab } from "../lib/sheets.ts";

type Input = { spreadsheetId: string; sheet: string; lastRow?: number };
type Output = { rows: { row: number; values: unknown }[]; lastRow: number };

// The last row seen is the last one the tab has room for: Google refuses a range below it.
const pastTheEnd = (e: any) => {
  if (/exceeds grid limits/i.test(e?.message)) return {};
  throw e;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = (range: string) => `/v4/spreadsheets/${encodeURIComponent(input.spreadsheetId)}/values/${encodeURIComponent(range)}`;
  const name = tab(input.sheet);
  if (input.lastRow === undefined) return { rows: [], lastRow: Math.max(1, ((await sheets(ctx, "GET", path(name))).values ?? []).length) };
  const [head, more] = await Promise.all([sheets(ctx, "GET", path(`${name}!1:1`)), sheets(ctx, "GET", path(`${name}!A${input.lastRow + 1}:ZZZ`)).catch(pastTheEnd)]);
  const columns: string[] = head.values?.[0] ?? [];
  const cells: string[][] = more.values ?? [];
  const rows = cells.map((c, at) => ({ row: input.lastRow! + 1 + at, values: Object.fromEntries(columns.map((k, x) => [k, String(c[x] ?? "")])) }));
  return { rows: rows.filter((_, at) => cells[at]!.length), lastRow: input.lastRow + cells.length };
}
