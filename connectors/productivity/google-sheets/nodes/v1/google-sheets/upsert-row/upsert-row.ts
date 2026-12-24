// google-sheets/upsert-row@1: Updates the row whose key column holds the value given, or adds one. Row 1 names the
// columns; columns not given keep what they have.
import { sheets, valuesPath, type SheetsCtx as Ctx, fail, tab, table } from "../lib/sheets.ts";

type Input = { spreadsheetId: string; sheet: string; key: string; values: Record<string, unknown> };
type Output = { status: "updated" | "created"; row: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = (range: string) => valuesPath(input.spreadsheetId, range);
  const { columns, rows } = table(await sheets(ctx, "GET", path(tab(input.sheet))));
  for (const name of [input.key, ...Object.keys(input.values)])
    if (!columns.includes(name)) throw fail("invalid_input", `the tab has no column "${name}"`);
  const key = input.values[input.key];
  if (key === undefined || key === null || key === "") throw fail("invalid_input", `values has no "${input.key}"`);
  const row = rows.find((r) => r.values[input.key] === String(key))?.row;
  // null leaves a cell as it is.
  const cells = [columns.map((name) => input.values[name] ?? null)];
  if (row) {
    await sheets(ctx, "PUT", `${path(`${tab(input.sheet)}!A${row}`)}?valueInputOption=RAW`, { majorDimension: "ROWS", values: cells });
    return { status: "updated", row };
  }
  const next = (rows.at(-1)?.row ?? 1) + 1;
  const added = await sheets(ctx, "POST", `${path(`${tab(input.sheet)}!A1`)}:append?valueInputOption=RAW`, { majorDimension: "ROWS", values: cells }, "; the row may have been added");
  return { status: "created", row: Number(/![A-Z]+(\d+)/.exec(added.updates?.updatedRange ?? "")?.[1] ?? next) };
}
