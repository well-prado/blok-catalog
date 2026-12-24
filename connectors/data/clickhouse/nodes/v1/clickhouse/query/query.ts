// clickhouse/query@1: runs one reading statement with ClickHouse's readonly mode on and answers its rows by column.
import { call, type Ctx } from "../lib/clickhouse.ts";

type Input = { sql: string; params?: Record<string, unknown>; maxRows?: number; timeoutSeconds?: number };
type Output = { rows: unknown[]; truncated: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const maxRows = input.maxRows ?? 1000;
  const timeoutSeconds = input.timeoutSeconds ?? 30;
  const { text } = await call(ctx, {
    sql: input.sql,
    params: input.params,
    settings: {
      readonly: 2, // reads only, and the statement cannot turn it off
      default_format: "JSON",
      // A 64-bit integer or a decimal comes as text, whatever the server's version: JSON numbers would round it.
      output_format_json_quote_64bit_integers: 1,
      output_format_json_quote_decimals: 1,
      max_execution_time: timeoutSeconds,
      // The server stops at the end of the block that passes the limit; the rest is cut here.
      max_result_rows: maxRows + 1,
      result_overflow_mode: "break",
    },
    timeoutSeconds,
    lost: "",
  });
  const rows: unknown[] = text.trim() ? parse(text) : [];
  return { rows: rows.slice(0, maxRows), truncated: rows.length > maxRows };
}

function parse(text: string): unknown[] {
  try {
    const { data } = JSON.parse(text);
    if (Array.isArray(data)) return data;
  } catch {}
  throw Object.assign(new Error("the answer is not in the JSON format: take FORMAT out of the statement"), { code: "invalid_input" });
}
