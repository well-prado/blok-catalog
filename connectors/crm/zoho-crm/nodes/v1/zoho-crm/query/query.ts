// zoho-crm/query@1: Reads records with a COQL select (up to 200 a page by its limit clause).
import { call, type Ctx } from "../lib/client.ts";

type Input = { query: string };
type Output = { records: unknown[]; more: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  // Zoho answers 204 with no body when nothing matches.
  const { data } = await call(ctx, "POST", "/crm/v8/coql", { json: { select_query: input.query } });
  return { records: data?.data ?? [], more: data?.info?.more_records === true };
}
