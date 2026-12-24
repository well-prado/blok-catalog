// google-sheets/add-tab@1: Adds a tab, with a header row when given. A name already there is conflict.
import { fail, type SheetsCtx as Ctx, tab, batch } from "../lib/sheets.ts";

type Input = { spreadsheetId: string; sheet: string; columns?: string[] };
type Output = { sheetId: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  let sheetId: number;
  try {
    const { replies } = await batch(ctx, input.spreadsheetId, [{ addSheet: { properties: { title: input.sheet } } }], "; the tab may have been added");
    sheetId = replies[0].addSheet.properties.sheetId;
  } catch (e: any) {
    if (e?.code === "invalid_input" && /already exists/i.test(e.message)) throw fail("conflict", e.message);
    throw e;
  }
  if (input.columns?.length)
    await batch(ctx, input.spreadsheetId, [{
      updateCells: {
        start: { sheetId, rowIndex: 0, columnIndex: 0 }, fields: "userEnteredValue",
        rows: [{ values: input.columns.map((stringValue) => ({ userEnteredValue: { stringValue } })) }],
      },
    }]);
  return { sheetId };
}
