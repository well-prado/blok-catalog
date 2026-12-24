// home-assistant/get-state@1: Reads one entity's state.
import { call, type Ctx, stateOf } from "../lib/client.ts";

type Input = { entityId: string };
type Output = { entityId: string; state: string; attributes: unknown; changedAt: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/api/states/${encodeURIComponent(input.entityId)}`);
  return stateOf(data);
}
