// A repository's webhooks, as ensure-webhook@1 and delete-webhook@1 read and write them.
import { at, call, connection, type Ctx, hasNext } from "./client.ts";
import type { Service } from "./registration.ts";

export type Where = { owner: string; repo: string };

export const webhooks = (ctx: Ctx, where: Where, ask?: { url: string; events: string[] }): Service => {
  const path = `${at(where)}/hooks`;
  // An update that leaves the secret out removes it at GitHub, so it always goes.
  const wanted = () => ({ active: true, events: ask!.events, config: { url: ask!.url, content_type: "json", secret: secretOf(ctx) } });
  return {
    list: async () => {
      const found: { id: string; url: string }[] = [];
      for (let page = 1; ; page++) {
        const { data, headers } = await call(ctx, "GET", path, { query: { per_page: 100, page } });
        for (const h of data) found.push({ id: String(h.id), url: h.config?.url ?? "" });
        if (!hasNext(headers)) return found;
      }
    },
    create: async () => ({ id: String((await call(ctx, "POST", path, { json: { name: "web", ...wanted() }, write: true })).data.id) }),
    update: async (h) => ({ id: String((await call(ctx, "PATCH", `${path}/${h.id}`, { json: wanted() })).data.id) }),
    remove: (id) => call(ctx, "DELETE", `${path}/${encodeURIComponent(id)}`),
  };
};

export function secretOf(ctx: Ctx): string {
  const secret = connection(ctx).webhookSecret;
  if (!secret) throw new Error("the github connection has no webhookSecret field: a webhook without one can be forged");
  return secret;
}
