// sqlserver/execute@1: runs one writing statement in a transaction of its own. SQL Server takes no idempotency key, so
// a step that has started before changes nothing and answers maybe_applied, unless `once` is on: then the step's key
// goes into the app's blok_once table in the same transaction, and a repeated step answers what the first one did.
// sqlserver_not_applied says the transaction never committed; upstream_unavailable that the answer to COMMIT was lost.
import { begin, cells, fail, failure, onceKey, request, undo, type Ctx } from "../lib/sqlserver.ts";

type Input = { sql: string; params?: Record<string, unknown>; once?: boolean; expectRows?: number; timeoutMs?: number };
type Output = { status: "applied" | "maybe_applied"; affectedRows?: number; rows?: unknown[] };

const DUPLICATE_KEY = 2627;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (/\b(commit|rollback)\b/i.test(input.sql)) throw fail("invalid_input", "the node opens and commits the transaction itself");
  const key = input.once && ctx.stepKey ? onceKey(ctx.stepKey) : null;
  if (!key && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_applied" };

  const timeout = input.timeoutMs ?? 30_000;
  const tx = await begin(ctx, "sqlserver_not_applied");
  let lost = "sqlserver_not_applied";
  try {
    if (key) {
      // A start still under way holds the key's row: this insert waits for it to end.
      const taken = await request(tx, { key }, timeout).query("INSERT INTO blok_once (step_key, result) VALUES (@key, '')")
        .then(() => false, (e) => (e?.number === DUPLICATE_KEY ? true : Promise.reject(e)));
      if (taken) return await earlier(ctx, key, timeout);
    }
    // A procedure can hold a COMMIT of its own, so a connection lost during one says nothing.
    if (/\bexec(ute)?\b/i.test(input.sql)) lost = "upstream_unavailable";
    const done = await request(tx, input.params ?? {}, timeout).query(input.sql);
    const affected = done.rowsAffected.at(-1) ?? 0;
    if (input.expectRows !== undefined && affected !== input.expectRows)
      throw fail("conflict", `the statement touched ${affected} rows, not ${input.expectRows}: nothing was changed`);
    const out: Output = { status: "applied", affectedRows: affected };
    if (done.recordset) out.rows = done.recordset.slice(0, 1000).map((row: any) => cells(row, done.recordset.columns));
    if (key) await request(tx, { key, result: JSON.stringify(out) }, timeout).query("UPDATE blok_once SET result = @result WHERE step_key = @key");
    lost = "upstream_unavailable";
    await tx.commit();
    return out;
  } catch (e: any) {
    await undo(tx);
    throw e?.code === "conflict" ? e : failure(e, lost);
  }
}

// What the step that holds the key did. The failed insert aborted its transaction, so this reads in another.
async function earlier(ctx: Ctx, key: string, timeout: number): Promise<Output> {
  const tx = await begin(ctx, "sqlserver_not_applied");
  try {
    const found = await request(tx, { key }, timeout).query("SELECT result FROM blok_once WHERE step_key = @key");
    return JSON.parse(found.recordset[0].result);
  } finally {
    await undo(tx);
  }
}
