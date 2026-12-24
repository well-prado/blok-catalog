// msgraph/read-sheet@1: Reads the cells of an Excel worksheet in OneDrive or SharePoint; with headers, each row by
// column name too.
import { graph, type GraphCtx as Ctx, item } from "../lib/client.ts";

type Input = {
  user?: string;
  siteId?: string;
  driveId?: string;
  path: string;
  sheet: string;
  range?: string;
  headers?: boolean;
};
type Output = { address: string; rows: unknown[][]; records?: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const cells = input.range ? `range(address=${encodeURIComponent(`'${input.range.replaceAll("'", "''")}'`)})` : "usedRange(valuesOnly=true)";
  const { body } = await graph(ctx, "GET", item(ctx, input, input.path, `/workbook/worksheets/${encodeURIComponent(input.sheet)}/${cells}`));
  const rows: unknown[][] = body.values ?? [];
  if (!input.headers) return { address: body.address ?? "", rows };
  const names = (rows[0] ?? []).map(String);
  return { address: body.address ?? "", rows, records: rows.slice(1).map((r) => Object.fromEntries(names.map((name, i) => [name, r[i] ?? ""]))) };
}
