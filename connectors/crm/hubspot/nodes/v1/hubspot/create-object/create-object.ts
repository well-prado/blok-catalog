// hubspot/create-object@1: Creates an object, linked to others when asked.
// HubSpot takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, linksTo } from "../lib/client.ts";

type Input = {
  objectType: string;
  properties: Record<string, unknown>;
  linkTo?: { objectType: string; objectId: string }[];
};
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const associations = await linksTo(ctx, input.objectType, input.linkTo);
  const { data } = await call(ctx, "POST", `/crm/v3/objects/${input.objectType}`, { json: { properties: input.properties, associations }, write: true });
  return { status: "created", id: String(data.id) };
}
