// home-assistant/list-states@1: Lists the states of every entity, or of one domain.
import { call, type Ctx, stateOf } from "../lib/client.ts";

type Input = { domain?: string };
type Output = { states: { entityId: string; state: string; attributes: unknown; changedAt: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/states");
  const wanted = input.domain ? data.filter((x: any) => x.entity_id.startsWith(`${input.domain}.`)) : data;
  return { states: wanted.map(stateOf) };
}
