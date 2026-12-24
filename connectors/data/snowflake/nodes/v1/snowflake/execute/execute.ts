// snowflake/execute@1: runs one writing statement on the Snowflake SQL API. The step's key makes the requestId, and a
// repeated step sends it again with retry=true, so Snowflake does not run a statement that already succeeded twice.
import { requestId, run, type Ctx } from "../lib/snowflake.ts";

type Input = { sql: string; params?: unknown[]; timeoutMs?: number };
type Output = { affectedRows: number; inserted: number; updated: number; deleted: number; queryId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const again = Boolean(ctx.stepKey) && ((ctx.stepStarts ?? 1) > 1 || (ctx.attempt ?? 1) > 1);
  const { stats, statementHandle } = await run(ctx, input.sql, input.params, input.timeoutMs ?? 60_000, requestId(ctx.stepKey), again);
  const inserted = stats?.numRowsInserted ?? 0;
  const updated = stats?.numRowsUpdated ?? 0;
  const deleted = stats?.numRowsDeleted ?? 0;
  return { affectedRows: inserted + updated + deleted, inserted, updated, deleted, queryId: statementHandle };
}
