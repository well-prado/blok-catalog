// airtable/get-schema@1: Lists a base's tables, with their fields and views.
import { call, type Ctx } from "../lib/client.ts";

type Input = { baseId: string };
type Output = {
  tables: { id: string; name: string; fields: { id: string; name: string; type: string; options: string[] }[]; views: { id: string; name: string }[] }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v0/meta/bases/${encodeURIComponent(input.baseId)}/tables`);
  const fieldOf = (f: any) => ({ id: f.id, name: f.name, type: f.type, options: (f.options?.choices ?? []).map((x: any) => x.name) });
  return {
    tables: data.tables.map((t: any) => ({
      id: t.id, name: t.name, fields: t.fields.map(fieldOf), views: (t.views ?? []).map((v: any) => ({ id: v.id, name: v.name })),
    })),
  };
}
