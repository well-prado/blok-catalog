// google-sheets/update-range@1: writes values into a range (spreadsheets.values.update). The same values into the
// same cells leave the same sheet, so a replayed step writes again with no harm.
import { sheets, valuesPath, type Cell, type SheetsCtx } from "../lib/sheets.ts";

type Input = { spreadsheetId: string; range: string; rows: Cell[][]; valueInputOption?: "RAW" | "USER_ENTERED" };
type Output = { spreadsheetId: string; updatedRange: string; updatedRows: number; updatedColumns: number; updatedCells: number };

export default async function execute(input: Input, ctx: SheetsCtx): Promise<Output> {
  const option = encodeURIComponent(input.valueInputOption ?? "RAW");
  const got = await sheets(ctx, "PUT", `${valuesPath(input.spreadsheetId, input.range)}?valueInputOption=${option}`, {
    range: input.range,
    majorDimension: "ROWS",
    values: input.rows,
  });
  return {
    spreadsheetId: input.spreadsheetId,
    updatedRange: got?.updatedRange ?? input.range,
    updatedRows: got?.updatedRows ?? 0,
    updatedColumns: got?.updatedColumns ?? 0,
    updatedCells: got?.updatedCells ?? 0,
  };
}
