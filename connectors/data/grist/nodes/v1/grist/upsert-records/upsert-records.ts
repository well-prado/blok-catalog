// grist/upsert-records@1: Adds records, or updates the ones whose key columns are equal; repeating it changes
// nothing.
import { call, type Ctx, recordsPath } from "../lib/client.ts";

type Input = {
  docId: string;
  table: string;
  records: { key: Record<string, unknown>; fields?: Record<string, unknown> }[];
  onlyUpdate?: boolean;
  onlyAdd?: boolean;
};
type Output = { saved: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const records = input.records.map((r) => ({ require: r.key, fields: r.fields }));
  await call(ctx, "PUT", recordsPath(input), { query: { noadd: input.onlyUpdate, noupdate: input.onlyAdd }, json: { records } });
  return { saved: records.length };
}
