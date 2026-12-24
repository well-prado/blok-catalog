// airtable/delete-records@1: Deletes up to 10 records. When one is not there, Airtable deletes none and says so.
import { call, type Ctx, tablePath } from "../lib/client.ts";

type Input = { baseId: string; table: string; recordIds: string[] };
type Output = { deletedIds: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const records = new URLSearchParams(input.recordIds.map((x) => ["records[]", x]));
  const { data } = await call(ctx, "DELETE", `${tablePath(input)}?${records}`);
  return { deletedIds: data.records.filter((x: any) => x.deleted).map((x: any) => x.id) };
}
