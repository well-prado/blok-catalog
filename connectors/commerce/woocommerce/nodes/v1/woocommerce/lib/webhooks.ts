// A store's webhooks, as ensure-webhook@1 and delete-webhook@1 read and write them. One webhook has one topic, so one
// url has a webhook for each topic it is asked for.
import { call, connection, type Ctx } from "./client.ts";
import type { Service } from "./registration.ts";

const PATH = "/wp-json/wc/v3/webhooks";

export const webhooks = (ctx: Ctx, topic: string, ask?: { url: string }): Service => {
  // active: WooCommerce turns a webhook off after 5 deliveries that failed.
  const wanted = () => ({ name: topic, topic, delivery_url: ask!.url, secret: secretOf(ctx), status: "active" });
  return {
    list: async () => {
      const found: { id: string; url: string }[] = [];
      for (let page = 1; ; page++) {
        const { data, headers } = await call(ctx, "GET", PATH, { query: { per_page: 100, page } });
        for (const h of data) if (h.topic === topic) found.push({ id: String(h.id), url: h.delivery_url });
        if (page >= Number(headers.get("x-wp-totalpages") ?? 1)) return found;
      }
    },
    create: async () => ({ id: String((await call(ctx, "POST", PATH, { json: wanted(), write: true })).data.id) }),
    update: async (h) => ({ id: String((await call(ctx, "PUT", `${PATH}/${h.id}`, { json: wanted() })).data.id) }),
    remove: (id) => call(ctx, "DELETE", `${PATH}/${encodeURIComponent(id)}`, { query: { force: true } }),
  };
};

export function secretOf(ctx: Ctx): string {
  const secret = connection(ctx).webhookSecret;
  if (!secret) throw new Error("the woocommerce connection has no webhookSecret field: a webhook without one can be forged");
  return secret;
}
