// mysql/query@1: runs one reading statement and answers its rows. Two guards keep it a read: the first word must be a
// reading one (MySQL runs DDL even inside a read-only transaction), and it runs in a READ ONLY transaction.
import { bind, cells, fail, failure, open, verb, within, type Ctx, type Row } from "../lib/mysql.ts";

type Input = { sql: string; params?: unknown[]; maxRows?: number; timeoutMs?: number };
type Output = { rows: unknown[]; truncated: boolean };

const READS = new Set(["select", "with", "show", "describe", "desc", "explain", "table", "values"]);

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!READS.has(verb(input.sql))) throw fail("invalid_input", "mysql/query@1 only reads: use mysql/execute@1 to change data");
  const max = input.maxRows ?? 1000;
  const conn = await open(ctx, "upstream_unavailable");
  const read = async () => {
    await conn.query("START TRANSACTION READ ONLY");
    const rows: Row[] = [];
    // Streamed, so a table larger than maxRows is never held in memory.
    const stream = (conn as any).connection.execute(input.sql, bind(input.params)).stream();
    for await (const row of stream) {
      if (rows.length === max) return { rows, truncated: true };
      rows.push(cells(row));
    }
    await conn.query("ROLLBACK");
    return { rows, truncated: false };
  };
  try {
    const out = await within(input.timeoutMs ?? 30_000, conn, read());
    if (out.truncated) conn.destroy(); // rows are still on their way in it
    else conn.release();
    return out;
  } catch (e) {
    conn.destroy();
    throw failure(e);
  }
}
