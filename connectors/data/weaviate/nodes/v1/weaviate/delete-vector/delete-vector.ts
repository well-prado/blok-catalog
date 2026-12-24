// weaviate/delete-vector@1: Deletes one vector by id; one that is not there is not_found.
import { call, type Ctx, uuidOf, named } from "../lib/client.ts";

type Input = { collection: string; id: string; tenant?: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/v1/objects/${named(input.collection)}/${uuidOf(input.id)}`, { query: { tenant: input.tenant } });
  return { deleted: true };
}
