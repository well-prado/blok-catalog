// airtable/list-bases@1: Lists the bases the token can see.
import { call, type Ctx } from "../lib/client.ts";

type Input = { offset?: string };
type Output = { bases: { id: string; name: string; permission: string }[]; offset: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v0/meta/bases", { query: { offset: input.offset } });
  return { bases: data.bases.map((x: any) => ({ id: x.id, name: x.name, permission: x.permissionLevel })), offset: data.offset ?? null };
}
