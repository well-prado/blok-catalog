// hubspot/update-object@1: Changes an object's properties. Only those given change.
import { call, type Ctx, objectOf } from "../lib/client.ts";

type Input = { objectType: string; objectId: string; idProperty?: string; properties: Record<string, unknown> };
type Output = {
  object: { id: string; properties: unknown; createdAt: string; updatedAt: string; archived: boolean };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PATCH", `/crm/v3/objects/${input.objectType}/${encodeURIComponent(input.objectId)}`, {
    query: { idProperty: input.idProperty }, json: { properties: input.properties },
  });
  return { object: objectOf(data) };
}
