// The account's webhook endpoints, as ensure-webhook@1 and delete-webhook@1 read and write them. Stripe shows an
// endpoint's secret only when it is made.
import { call, type Ctx, fail, get } from "./client.ts";
import type { Service } from "./registration.ts";

const PATH = "/v1/webhook_endpoints";

export const webhooks = (ctx: Ctx, ask?: { url: string; events: string[]; connect?: boolean; apiVersion?: string }): Service => {
  // One step sends several writes, and Stripe refuses a key it saw with another request.
  const write = (what: string, method: "POST" | "DELETE", path: string, params: Record<string, unknown>) =>
    call({ ...ctx, stepKey: ctx.stepKey ? `${ctx.stepKey}:${what}` : null }, method, path, params);
  return {
    list: async () => {
      const found: { id: string; url: string }[] = [];
      for (let starting_after: string | undefined; ; ) {
        const page = await get(ctx, PATH, { limit: 100, starting_after });
        for (const h of page.data) found.push({ id: h.id, url: h.url });
        if (!page.has_more) return found;
        starting_after = page.data.at(-1).id;
      }
    },
    create: async () => {
      const h = await write("create", "POST", PATH, { url: ask!.url, enabled_events: ask!.events, connect: ask!.connect, api_version: ask!.apiVersion });
      if (typeof h.secret !== "string" || !h.secret) throw fail("upstream_unavailable", "Stripe made the endpoint and gave no secret");
      return { id: h.id, secret: h.secret };
    },
    update: async (h) => ({ id: (await write(`update:${h.id}`, "POST", `${PATH}/${h.id}`, { url: ask!.url, enabled_events: ask!.events, disabled: false })).id }),
    remove: (id) => write(`delete:${id}`, "DELETE", `${PATH}/${encodeURIComponent(id)}`, {}),
    secretOnce: true,
  };
};
