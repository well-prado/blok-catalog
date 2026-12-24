// hubspot/add-note@1: Writes a note in the timeline of a contact, company, deal or ticket.
// HubSpot takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, linksTo } from "../lib/client.ts";

type Input = { body: string; linkTo: { objectType: string; objectId: string }[]; ownerId?: string; at?: string };
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const at = input.at ?? new Date((ctx as { now?: number }).now ?? Date.now()).toISOString();
  const associations = await linksTo(ctx, "notes", input.linkTo);
  const { data } = await call(ctx, "POST", "/crm/v3/objects/notes", {
    json: { properties: { hs_note_body: input.body, hs_timestamp: at, hubspot_owner_id: input.ownerId }, associations }, write: true,
  });
  return { status: "created", id: String(data.id) };
}
