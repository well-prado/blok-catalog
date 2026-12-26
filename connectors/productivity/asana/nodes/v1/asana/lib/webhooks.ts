// The webhooks this app made in a workspace, as ensure-webhook@1 and delete-webhook@1 read and write them.
import { call, type Ctx, fail } from "./client.ts";
import type { Service } from "./registration.ts";

export type Filter = { resource_type: string; resource_subtype?: string; action?: string; fields?: string[] };
export type Where = { workspace: string; resource: string };

export const webhooks = (ctx: Ctx, where: Where, ask?: { url: string; filters?: Filter[] }): Service => ({
  list: async () => {
    const found: { id: string; url: string }[] = [];
    for (let offset: string | undefined; ; ) {
      const { data } = await call(ctx, "GET", "/webhooks", { query: { ...where, opt_fields: "target", limit: 100, offset } });
      for (const h of data.data) found.push({ id: h.gid, url: h.target });
      offset = data.next_page?.offset ?? undefined;
      if (!offset) return found;
    }
  },
  create: async () => {
    const { data } = await call(ctx, "POST", "/webhooks", { json: { data: { resource: where.resource, target: ask!.url, filters: ask!.filters } }, write: true });
    const secret = data["X-Hook-Secret"];
    if (typeof secret !== "string" || !secret) throw fail("upstream_unavailable", "Asana made the webhook and gave no X-Hook-Secret");
    return { id: data.data.gid, secret };
  },
  // Only the filters of a webhook change, never its address.
  update: async (h) => {
    if (h.url !== ask!.url) return null;
    await call(ctx, "PUT", `/webhooks/${h.id}`, { json: { data: { filters: ask!.filters ?? [] } } });
    return { id: h.id };
  },
  remove: (id) => call(ctx, "DELETE", `/webhooks/${encodeURIComponent(id)}`),
  secretOnce: true,
  oneByUrl: true,
});
