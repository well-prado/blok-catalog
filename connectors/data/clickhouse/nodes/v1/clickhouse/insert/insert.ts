// clickhouse/insert@1: inserts up to 100,000 rows into a table in one INSERT.
// The step's key goes as insert_deduplication_token, so a table that keeps those (Replicated, Shared, or MergeTree with
// non_replicated_deduplication_window) takes a repeated step once. For any other table a step that has started before
// sends nothing and answers maybe_inserted.
import { call, type Ctx } from "../lib/clickhouse.ts";

type Input = { table: string; rows: Record<string, unknown>[]; timeoutSeconds?: number };
type Output = { status: "inserted" | "maybe_inserted"; rows: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const timeoutSeconds = input.timeoutSeconds ?? 60;
  const table = input.table.split(".").map((part) => `\`${part}\``).join(".");
  if ((ctx.stepStarts ?? 1) > 1 && !(await deduplicates(input.table, ctx))) return { status: "maybe_inserted", rows: input.rows.length };
  await call(ctx, {
    sql: `INSERT INTO ${table} FORMAT JSONEachRow`,
    rows: input.rows.map((row) => JSON.stringify(row)).join("\n"),
    settings: {
      async_insert: 0, // on by default since 26: it would answer for a buffer shared with other inserts
      ...(ctx.stepKey ? { insert_deduplicate: 1, insert_deduplication_token: ctx.stepKey, deduplicate_blocks_in_dependent_materialized_views: 1 } : {}),
      input_format_skip_unknown_fields: 0, // a misspelled column is an error, not a lost value
      date_time_input_format: "best_effort", // ISO 8601, as JSON writes a date
      max_execution_time: timeoutSeconds,
    },
    timeoutSeconds,
    lost: "; the rows may have been inserted",
  });
  return { status: "inserted", rows: input.rows.length };
}

async function deduplicates(name: string, ctx: Ctx): Promise<boolean> {
  const [table, database] = name.split(".").reverse();
  const { text } = await call(ctx, {
    sql: `SELECT engine, create_table_query AS ddl FROM system.tables
      WHERE database = ${database ? "{database:String}" : "currentDatabase()"} AND name = {table:String} FORMAT JSONEachRow`,
    params: { table, ...(database ? { database } : {}) },
    timeoutSeconds: 10,
    lost: "",
  });
  if (!text.trim()) return false;
  const { engine, ddl } = JSON.parse(text);
  const off = /\b(non_)?replicated_deduplication_window = 0\b/.test(ddl);
  return !off && (/^(Replicated|Shared).*MergeTree$/.test(engine) || /\bnon_replicated_deduplication_window = \d/.test(ddl));
}
