// grist/query@1: Runs a SELECT over a document's tables.
import { call, type Ctx } from "../lib/client.ts";

type Input = { docId: string; sql: string; args?: unknown[]; timeoutMs?: number };
type Output = { rows: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/api/docs/${encodeURIComponent(input.docId)}/sql`, { json: { sql: input.sql, args: input.args, timeout: input.timeoutMs } });
  return { rows: data.records.map((r: any) => r.fields) };
}
