// google-sheets/append-rows@1: appends rows after the table in a range (spreadsheets.values.append).
// Sheets takes no idempotency key, so a step that has started before (ctx.stepStarts > 1: a crash or timeout after
// it began) appends nothing and answers maybe_appended.
import { sheets, valuesPath, type Cell, type SheetsCtx } from "../lib/sheets.ts";

type Input = { spreadsheetId: string; range: string; rows: Cell[][]; valueInputOption?: "RAW" | "USER_ENTERED" };
type Output = {
  status: "appended" | "maybe_appended";
  spreadsheetId: string;
  updatedRange?: string;
  updatedRows?: number;
  updatedCells?: number;
};

export default async function execute(input: Input, ctx: SheetsCtx): Promise<Output> {
  if (!ctx.connections?.sheets?.accessToken) throw new Error("the sheets connection has no accessToken field");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_appended", spreadsheetId: input.spreadsheetId };
  const option = encodeURIComponent(input.valueInputOption ?? "RAW");
  const got = await sheets(
    ctx,
    "POST",
    `${valuesPath(input.spreadsheetId, input.range)}:append?valueInputOption=${option}`,
    { majorDimension: "ROWS", values: input.rows },
    "; the rows may have been appended",
  );
  const u = got?.updates ?? {};
  return {
    status: "appended",
    spreadsheetId: input.spreadsheetId,
    updatedRange: u.updatedRange,
    updatedRows: u.updatedRows ?? 0,
    updatedCells: u.updatedCells ?? 0,
  };
}
