// msgraph/append-table-rows@1: Adds rows at the end of a table in an Excel file.
// Microsoft Graph takes no idempotency key, so a step that has started before does nothing and answers maybe_appended.
import { graph, type GraphCtx as Ctx, item } from "../lib/client.ts";

type Input = { user?: string; siteId?: string; driveId?: string; path: string; table: string; rows: unknown[][] };
type Output = { status: "appended" | "maybe_appended"; added?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_appended" };
  const path = item(ctx, input, input.path, `/workbook/tables/${encodeURIComponent(input.table)}/rows`);
  await graph(ctx, "POST", path, { body: { values: input.rows }, maybe: "; the rows may have been added" });
  return { status: "appended", added: input.rows.length };
}
