// turso/batch@1: runs several SQL statements on a Turso (libSQL) database in one transaction, in one HTTP request: a
// Hrana batch of BEGIN, each statement only when the one before succeeded, COMMIT, and ROLLBACK when anything failed.
// Either every statement lands or none does.
import { pipeline, resultOf, sqlFailure, stmtOf, fail, type Ctx, type Result, type Stmt } from "../lib/client.ts";

export default async function execute(input: { statements: Stmt[] }, ctx: Ctx): Promise<{ results: Result[] }> {
  const send = pipeline(ctx);
  const list = input.statements ?? [];
  if (!list.length) throw fail("invalid_input", "statements must hold at least one statement");
  const stmts = list.map(stmtOf);
  const ok = (step: number) => ({ type: "ok", step });
  const steps: Record<string, unknown>[] = [{ stmt: { sql: "BEGIN" } }];
  stmts.forEach((stmt, i) => steps.push({ stmt, condition: ok(i) }));
  const commit = steps.length;
  steps.push({ stmt: { sql: "COMMIT" }, condition: ok(commit - 1) });
  steps.push({ stmt: { sql: "ROLLBACK" }, condition: { type: "not", cond: ok(commit) } });

  const [first] = await send([{ type: "batch", batch: { steps } }]);
  if (first?.type === "error") throw sqlFailure(first.error);
  const result = first?.response?.result;
  if (first?.type !== "ok" || !Array.isArray(result?.step_results)) throw sqlFailure({ message: "Turso answered no batch result" });
  const errors: any[] = result.step_errors ?? [];
  for (let i = 0; i <= commit; i++)
    if (errors[i]) throw sqlFailure(errors[i], i === 0 ? "BEGIN: " : i === commit ? "COMMIT: " : `statement ${i - 1}: `);
  if (!result.step_results[commit]) throw sqlFailure({ message: "the transaction did not commit" });
  return { results: stmts.map((_, i) => resultOf(result.step_results[i + 1])) };
}
