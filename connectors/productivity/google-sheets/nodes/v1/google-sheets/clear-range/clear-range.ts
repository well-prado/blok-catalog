// google-sheets/clear-range@1: Empties a range's values; formats stay.
import { sheets, valuesPath, type SheetsCtx as Ctx } from "../lib/sheets.ts";

type Input = { spreadsheetId: string; range: string };
type Output = { clearedRange: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const got = await sheets(ctx, "POST", `${valuesPath(input.spreadsheetId, input.range)}:clear`, {});
  return { clearedRange: got.clearedRange ?? input.range };
}
