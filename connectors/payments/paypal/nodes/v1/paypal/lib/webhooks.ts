// The REST app's webhooks, as ensure-webhook@1 and delete-webhook@1 read and write them. PayPal gives no secret:
// verify-webhook@1 checks a notice by the webhook's id.
import { call, type Ctx } from "./client.ts";
import type { Service } from "./registration.ts";

const PATH = "/v1/notifications/webhooks";

type Hook = { id: string; url: string; events: string[] };
const sorted = (events: string[]) => [...events].sort().join(" ");

export const webhooks = (ctx: Ctx, ask?: { url: string; events: string[] }): Service<Hook> => {
  const types = () => ask!.events.map((name) => ({ name }));
  return {
    list: async () => ((await call(ctx, PATH, { method: "GET", what: "list webhooks" })).webhooks ?? []).map((h: any) => ({ id: h.id, url: h.url, events: (h.event_types ?? []).map((e: any) => e.name) })),
    create: async () => ({ id: (await call(ctx, PATH, { body: { url: ask!.url, event_types: types() }, what: "make a webhook" })).id }),
    update: async (h) => {
      // PayPal refuses a change that changes nothing.
      const change = [
        ...(h.url === ask!.url ? [] : [{ op: "replace", path: "/url", value: ask!.url }]),
        ...(sorted(h.events) === sorted(ask!.events) ? [] : [{ op: "replace", path: "/event_types", value: types() }]),
      ];
      if (!change.length) return { id: h.id };
      return { id: (await call(ctx, `${PATH}/${h.id}`, { method: "PATCH", body: change, what: "change a webhook" })).id };
    },
    remove: (id) => call(ctx, `${PATH}/${encodeURIComponent(id)}`, { method: "DELETE", what: "delete a webhook" }),
  };
};
