// The webhooks of the connection's token, as ensure-webhook@1 and delete-webhook@1 read and write them. Trello signs
// with the Power-Up's secret, so none is set here.
import { call, connection, type Ctx } from "./client.ts";
import type { Service } from "./registration.ts";

export const webhooks = (ctx: Ctx, modelId: string, ask?: { url: string; description?: string }): Service => {
  const wanted = () => ({ callbackURL: ask!.url, idModel: modelId, description: ask!.description, active: true });
  return {
    list: async () =>
      (await call(ctx, "GET", `/1/tokens/${encodeURIComponent(connection(ctx).token!)}/webhooks`)).data
        .filter((h: any) => h.idModel === modelId).map((h: any) => ({ id: h.id, url: h.callbackURL })),
    create: async () => ({ id: (await call(ctx, "POST", "/1/webhooks", { json: wanted(), write: true })).data.id }),
    update: async (h) => ({ id: (await call(ctx, "PUT", `/1/webhooks/${h.id}`, { json: wanted() })).data.id }),
    remove: (id) => call(ctx, "DELETE", `/1/webhooks/${encodeURIComponent(id)}`),
  };
};
