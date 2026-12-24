// google-sheets/find-rows@1: Finds the rows of a tab whose columns hold the given values. Row 1 names the columns;
// no values gives every row.
import { sheets, valuesPath, type SheetsCtx as Ctx, fail, tab, table } from "../lib/sheets.ts";

type Input = { spreadsheetId: string; sheet: string; where?: Record<string, unknown>; limit?: number };
type Output = { rows: { row: number; values: unknown }[]; found: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { columns, rows } = table(await sheets(ctx, "GET", valuesPath(input.spreadsheetId, tab(input.sheet))));
  const where = Object.entries(input.where ?? {});
  for (const [name] of where) if (!columns.includes(name)) throw fail("invalid_input", `the tab has no column "${name}"`);
  const hits = rows.filter((r) => where.every(([name, value]) => r.values[name] === String(value)));
  return { rows: hits.slice(0, input.limit ?? 1000), found: hits.length };
}
