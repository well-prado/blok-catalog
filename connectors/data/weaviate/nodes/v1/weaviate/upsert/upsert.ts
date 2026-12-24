// weaviate/upsert@1: Weaviate writes the good objects of a batch and refuses the others one by one; repeating the
// batch is safe.
import { call, fail, type Ctx, KEY, uuidOf, named } from "../lib/client.ts";

type Input = {
  collection: string;
  items: { id: string; vector: number[]; metadata?: Record<string, unknown> }[];
  tenant?: string;
};
type Output = { upserted: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const objects = input.items.map((x) => ({
    class: named(input.collection), id: uuidOf(x.id), vector: x.vector, tenant: input.tenant, properties: { ...x.metadata, [KEY]: x.id },
  }));
  const { data } = await call(ctx, "POST", "/v1/batch/objects", { json: { objects } });
  const refused = data.find((x: any) => x.result?.errors?.error?.length);
  if (refused) throw fail("invalid_input", `${refused.properties?.[KEY] ?? refused.id}: ${refused.result.errors.error[0].message}`);
  return { upserted: data.length };
}
