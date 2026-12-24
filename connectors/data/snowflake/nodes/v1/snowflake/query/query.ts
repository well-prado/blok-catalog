// snowflake/query@1: runs one reading statement on the Snowflake SQL API and answers its rows.
import { fail, requestId, rowsOf, run, type Ctx } from "../lib/snowflake.ts";

type Input = { sql: string; params?: unknown[]; maxRows?: number; timeoutMs?: number };
type Output = { rows: unknown[]; truncated: boolean; queryId: string };

const READS = /^(?:\s|\(|--[^\n]*(?:\n|$)|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*(?:select|with|show|describe|desc|explain|list|ls)\b/i;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  // ->> chains another statement, of any kind, after the first.
  if (!READS.test(input.sql) || input.sql.includes("->>"))
    throw fail("invalid_input", "snowflake/query@1 only reads: use snowflake/execute@1 to change data");
  const result = await run(ctx, input.sql, input.params, input.timeoutMs ?? 60_000, requestId(), false);
  return { ...(await rowsOf(ctx, result, input.maxRows ?? 1000)), queryId: result.statementHandle };
}
