// clickhouse/execute@1: runs one statement that changes data or tables (INSERT .. SELECT, DELETE, ALTER, CREATE).
// ClickHouse has no key for these, so a step that has started before does nothing and answers maybe_done, unless the
// caller says the statement can run twice.
import { call, type Ctx } from "../lib/clickhouse.ts";

type Input = { sql: string; params?: Record<string, unknown>; repeatable?: boolean; timeoutSeconds?: number };
type Output = { status: "done" | "maybe_done"; writtenRows?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1 && !input.repeatable) return { status: "maybe_done" };
  const timeoutSeconds = input.timeoutSeconds ?? 60;
  const { summary } = await call(ctx, {
    sql: input.sql,
    params: input.params,
    // An ALTER .. UPDATE or DELETE ends when the data changed, not when it was queued.
    settings: { async_insert: 0, mutations_sync: 1, max_execution_time: timeoutSeconds },
    timeoutSeconds,
    lost: "; the statement may have run",
  });
  return { status: "done", writtenRows: Number(summary.written_rows ?? 0) };
}
