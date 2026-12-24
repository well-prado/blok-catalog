// sqlserver/query@1: runs one query and answers its rows. It always runs in a transaction that is rolled back, so a
// statement that writes leaves nothing behind; COMMIT is refused, since it would.
import { begin, cells, fail, failure, request, undo, type Ctx, type Row } from "../lib/sqlserver.ts";

type Input = { sql: string; params?: Record<string, unknown>; maxRows?: number; timeoutMs?: number };
type Output = { rows: unknown[]; truncated: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (/\bcommit\b/i.test(input.sql)) throw fail("invalid_input", "sqlserver/query@1 only reads: use sqlserver/execute@1 to change data");
  const max = input.maxRows ?? 1000;
  const tx = await begin(ctx, "upstream_unavailable");
  try {
    const req = request(tx, input.params ?? {}, input.timeoutMs ?? 30_000);
    req.stream = true; // a table larger than maxRows is never held in memory
    return await new Promise<Output>((resolve, reject) => {
      const rows: Row[] = [];
      let columns: Record<string, any> = {};
      let sets = 0;
      let truncated = false;
      let refused: unknown;
      req.on("recordset", (c) => void (++sets === 1 && (columns = c)));
      req.on("row", (row: Row) => {
        if (sets > 1 || truncated) return;
        if (rows.length < max) return void rows.push(cells(row, columns));
        truncated = true;
        req.cancel();
      });
      req.on("error", (e) => (refused ??= e));
      req.on("done", () => (refused && !truncated ? reject(refused) : resolve({ rows, truncated })));
      req.query(input.sql);
    });
  } catch (e) {
    throw failure(e);
  } finally {
    await undo(tx);
  }
}
