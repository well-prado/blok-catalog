// mysql/execute@1: runs one writing statement in a transaction of its own. MySQL takes no idempotency key, so a step
// that has started before changes nothing and answers maybe_applied, unless `once` is on: then the step's key goes into
// the app's blok_once table in the same transaction, and a repeated step answers what the first one did.
// mysql_not_applied says the transaction never committed; upstream_unavailable that the answer to COMMIT was lost.
import { bind, fail, failure, onceKey, open, verb, within, type Ctx } from "../lib/mysql.ts";

type Input = { sql: string; params?: unknown[]; once?: boolean; expectRows?: number; timeoutMs?: number };
type Output = { status: "applied" | "maybe_applied"; affectedRows?: number; insertId?: string };

// Statements that cannot commit by themselves. DDL commits at once in MySQL, and a procedure may.
const HELD = new Set(["insert", "update", "delete", "replace", "with"]);
const DUPLICATE_KEY = 1062;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = input.once && ctx.stepKey ? onceKey(ctx.stepKey) : null;
  const held = HELD.has(verb(input.sql));
  if (input.once && !held) throw fail("invalid_input", "once needs an INSERT, UPDATE, DELETE or REPLACE: MySQL commits anything else at once");
  if (!key && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_applied" };

  const conn = await open(ctx, "mysql_not_applied");
  let lost = "mysql_not_applied";
  const write = async (): Promise<Output> => {
    await conn.query("START TRANSACTION");
    if (key) {
      const earlier = await claim(key);
      if (earlier) return earlier;
    }
    if (!held) lost = "upstream_unavailable";
    const [done] = (await conn.execute(input.sql, bind(input.params))) as any[];
    const affected = Number(done?.affectedRows ?? 0);
    if (input.expectRows !== undefined && affected !== input.expectRows)
      throw fail("conflict", `the statement touched ${affected} rows, not ${input.expectRows}: nothing was changed`);
    const out: Output = { status: "applied", affectedRows: affected };
    if (done?.insertId && String(done.insertId) !== "0") out.insertId = String(done.insertId);
    if (key) await conn.execute("UPDATE blok_once SET result = ? WHERE step_key = ?", [JSON.stringify(out), key]);
    lost = "upstream_unavailable";
    await conn.query("COMMIT");
    return out;
  };
  // Takes the key, or answers what the step that holds it did (a start still under way is waited for by the insert).
  const claim = async (stepKey: string): Promise<Output | null> => {
    try {
      await conn.execute("INSERT INTO blok_once (step_key, result) VALUES (?, '')", [stepKey]);
      return null;
    } catch (e: any) {
      if (e?.errno !== DUPLICATE_KEY) throw e;
      const [rows] = (await conn.execute("SELECT result FROM blok_once WHERE step_key = ?", [stepKey])) as any[];
      await conn.query("ROLLBACK");
      return JSON.parse(rows[0].result);
    }
  };
  try {
    const out = await within(input.timeoutMs ?? 30_000, conn, write());
    conn.release();
    return out;
  } catch (e: any) {
    conn.destroy(); // rolls back
    throw ["conflict", "timeout"].includes(e?.code) ? e : failure(e, lost);
  }
}
