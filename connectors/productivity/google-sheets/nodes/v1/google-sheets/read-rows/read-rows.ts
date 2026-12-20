// google-sheets/read-rows@1: reads a range (spreadsheets.values.get) as rows, and as records keyed by the first row.
import { sheets, valuesPath, type SheetsCtx } from "../lib/sheets.ts";

type Input = { spreadsheetId: string; range: string; headers?: boolean };
type Output = { range: string; rows: string[][]; records?: Record<string, string>[] };

export default async function execute(input: Input, ctx: SheetsCtx): Promise<Output> {
  const got = await sheets(ctx, "GET", valuesPath(input.spreadsheetId, input.range));
  const rows: string[][] = got?.values ?? [];
  if (!input.headers) return { range: got?.range ?? input.range, rows };
  const [header = [], ...data] = rows;
  const records = data.map((row) =>
    Object.fromEntries(header.flatMap((name, i) => (name === "" ? [] : [[name, row[i] ?? ""]]))),
  );
  return { range: got?.range ?? input.range, rows, records };
}
