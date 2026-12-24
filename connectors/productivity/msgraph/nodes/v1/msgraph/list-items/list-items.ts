// msgraph/list-items@1: Lists a SharePoint list's items with their columns, a page at a time.
import { graph, type GraphCtx as Ctx, nextPage, pageOr } from "../lib/client.ts";

type Input = { siteId: string; listId: string; filter?: string; limit?: number; cursor?: string };
type Output = { items: { id: string; url: string; fields: unknown }[]; cursor: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const q = new URLSearchParams({ $expand: "fields", $top: String(input.limit ?? 100) });
  if (input.filter) q.set("$filter", input.filter);
  const first = `/v1.0/sites/${encodeURIComponent(input.siteId)}/lists/${encodeURIComponent(input.listId)}/items?${q}`;
  const { body } = await graph(ctx, "GET", pageOr(input.cursor, first));
  return { items: body.value.map((x: any) => ({ id: x.id, url: x.webUrl ?? "", fields: x.fields ?? {} })), cursor: nextPage(body) };
}
