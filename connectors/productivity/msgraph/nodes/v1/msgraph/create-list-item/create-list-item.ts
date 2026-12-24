// msgraph/create-list-item@1: Adds an item to a SharePoint list.
// Microsoft Graph takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { graph, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { siteId: string; listId: string; fields: Record<string, unknown> };
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const path = `/v1.0/sites/${encodeURIComponent(input.siteId)}/lists/${encodeURIComponent(input.listId)}/items`;
  const { body } = await graph(ctx, "POST", path, { body: { fields: input.fields }, maybe: "; the item may have been created" });
  return { status: "created", id: body.id, url: body.webUrl };
}
