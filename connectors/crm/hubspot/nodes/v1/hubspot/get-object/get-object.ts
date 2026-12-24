// hubspot/get-object@1: Reads one object by id, or by a unique property such as a contact's email.
import { call, type Ctx, objectOf } from "../lib/client.ts";

type Input = {
  objectType: string;
  objectId: string;
  idProperty?: string;
  properties?: string[];
  associations?: string[];
};
type Output = {
  object: { id: string; properties: unknown; createdAt: string; updatedAt: string; archived: boolean };
  links: { objectType: string; objectId: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/crm/v3/objects/${input.objectType}/${encodeURIComponent(input.objectId)}`, {
    query: { idProperty: input.idProperty, properties: input.properties?.join(","), associations: input.associations?.join(",") },
  });
  const links = Object.entries<any>(data.associations ?? {}).flatMap(([objectType, x]) => x.results.map((y: any) => ({ objectType, objectId: String(y.id) })));
  return { object: objectOf(data), links: links.filter((x, i) => links.findIndex((y) => y.objectType === x.objectType && y.objectId === x.objectId) === i) };
}
