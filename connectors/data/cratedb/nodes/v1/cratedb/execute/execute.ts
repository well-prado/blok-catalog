// cratedb/execute@1: Runs one INSERT, UPDATE or DELETE, once or for many rows.
// CrateDB takes no idempotency key, so a step that has started before does nothing and answers maybe_done.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { sql: string; args?: unknown[]; bulkArgs?: unknown[][] };
type Output = { status: "done" | "maybe_done"; rows?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_done" };
  if (input.args && input.bulkArgs) throw fail("invalid_input", "give either args or bulkArgs");
  const { data } = await call(ctx, "POST", "/_sql", { json: { stmt: input.sql, args: input.args, bulk_args: input.bulkArgs }, write: true });
  const failed = (data.results ?? []).filter((r: any) => r.rowcount === -2).length;
  if (failed) throw fail("provider_rejected", `CrateDB refused ${failed} of ${data.results.length} rows; the others were written`);
  return { status: "done", rows: data.results ? data.results.reduce((sum: number, r: any) => sum + r.rowcount, 0) : data.rowcount };
}
