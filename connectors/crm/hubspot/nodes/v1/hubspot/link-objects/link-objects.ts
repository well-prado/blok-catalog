// hubspot/link-objects@1: Links two objects with HubSpot's usual label. Repeating it leaves one link.
import { call, type Ctx } from "../lib/client.ts";

type Input = { fromType: string; fromId: string; toType: string; toId: string };
type Output = { linked: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const [fromType, fromId, toType, toId] = [input.fromType, input.fromId, input.toType, input.toId].map(encodeURIComponent);
  await call(ctx, "PUT", `/crm/v4/objects/${fromType}/${fromId}/associations/default/${toType}/${toId}`);
  return { linked: true };
}
