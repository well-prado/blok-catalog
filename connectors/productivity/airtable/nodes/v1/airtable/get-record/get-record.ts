// airtable/get-record@1: Reads one record.
import { call, type Ctx, tablePath } from "../lib/client.ts";

type Input = { baseId: string; table: string; recordId: string };
type Output = { id: string; createdTime: string; fields: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${tablePath(input)}/${encodeURIComponent(input.recordId)}`);
  return { id: data.id, createdTime: data.createdTime, fields: data.fields ?? {} };
}
