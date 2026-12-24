// pgvector/delete@1: by ids or by metadata. Safe to repeat: what is gone does not match again.
import { fail, tableOf, transaction, where, type Ctx, type Filter } from "../lib/pg.ts";

type Input = { collection: string; ids?: string[]; filter?: Filter };

export default async function execute(input: Input, ctx: Ctx): Promise<{ deleted: number }> {
  const table = tableOf(input.collection);
  const byFilter = Object.keys(input.filter ?? {}).length > 0;
  if (Boolean(input.ids?.length) === byFilter) throw fail("invalid_input", "give ids or filter, one of them");
  const params: unknown[] = [];
  const test = byFilter ? where(input.filter, params) : `id::text IN (SELECT jsonb_array_elements_text($${params.push(JSON.stringify(input.ids))}::text::jsonb))`;
  const gone = await transaction(ctx, "READ WRITE", (run) => run(`WITH gone AS (DELETE FROM ${table} WHERE ${test} RETURNING 1) SELECT count(*)::int AS n FROM gone`, params));
  return { deleted: gone[0].n };
}
