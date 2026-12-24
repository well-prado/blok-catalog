// quickbooks/query@1: Reads any entity with QuickBooks' query language, up to 1000 rows.
import { call, type Ctx, company } from "../lib/client.ts";

type Input = { query: string };
type Output = { entity: string | null; rows: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${company(ctx)}/query`, { query: { query: input.query } });
  const [entity, rows] = Object.entries(data.QueryResponse ?? {}).find(([, v]) => Array.isArray(v)) ?? [null, []];
  return { entity, rows: rows as unknown[] };
}
