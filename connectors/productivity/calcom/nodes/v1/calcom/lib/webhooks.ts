// The user's webhooks, as ensure-webhook@1 and delete-webhook@1 read and write them.
import { calcom, type CalcomCtx } from "./client.ts";
import type { Service } from "./registration.ts";

const VERSION = "2024-08-13";
const PAGE = 100;

export const webhooks = (ctx: CalcomCtx, ask?: { url: string; events: string[] }): Service => {
  const wanted = () => ({ active: true, subscriberUrl: ask!.url, triggers: ask!.events, secret: secretOf(ctx) });
  return {
    list: async () => {
      const found: { id: string; url: string }[] = [];
      for (let skip = 0; ; skip += PAGE) {
        const { data } = await calcom(ctx, "GET", `/v2/webhooks?take=${PAGE}&skip=${skip}`, VERSION);
        for (const h of data) found.push({ id: String(h.id), url: h.subscriberUrl });
        if (data.length < PAGE) return found;
      }
    },
    create: async () => ({ id: String((await calcom(ctx, "POST", "/v2/webhooks", VERSION, wanted())).data.id) }),
    update: async (h) => ({ id: String((await calcom(ctx, "PATCH", `/v2/webhooks/${h.id}`, VERSION, wanted())).data.id) }),
    remove: (id) => calcom(ctx, "DELETE", `/v2/webhooks/${encodeURIComponent(id)}`, VERSION),
  };
};

export function secretOf(ctx: CalcomCtx): string {
  const secret = ctx.connections?.calcom?.webhookSecret;
  if (!secret) throw new Error("the calcom connection has no webhookSecret field: a webhook without one can be forged");
  return secret;
}
