// hubspot/archive-object@1: Moves an object to HubSpot's recycle bin, where it can be restored for 90 days.
import { call, type Ctx } from "../lib/client.ts";

type Input = { objectType: string; objectId: string };
type Output = { archived: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/crm/v3/objects/${input.objectType}/${encodeURIComponent(input.objectId)}`);
  return { archived: true };
}
