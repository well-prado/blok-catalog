// The account's webhook subscriptions, as ensure-webhook@1 and delete-webhook@1 read and write them.
import { call, connection, type Ctx, uuidOf } from "./client.ts";
import type { Service } from "./registration.ts";

type Hook = { id: string; url: string; events: string[] };
export type Event = "invitee.created" | "invitee.canceled" | "invitee_no_show.created" | "invitee_no_show.deleted" | "routing_form_submission.created";
const sorted = (events: string[]) => [...events].sort().join(" ");

export const webhooks = async (ctx: Ctx, everyone: boolean | undefined, ask?: { url: string; events: Event[] }): Promise<Service<Hook>> => {
  const { resource: me } = (await call(ctx, "GET", "/users/me")).data;
  const scope = everyone ? { organization: me.current_organization, scope: "organization" } : { organization: me.current_organization, user: me.uri, scope: "user" };
  return {
    list: async () => {
      const found: Hook[] = [];
      for (let page_token: string | undefined; ; ) {
        const { data } = await call(ctx, "GET", "/webhook_subscriptions", { query: { ...scope, count: 100, page_token } });
        for (const h of data.collection) found.push({ id: uuidOf(h.uri), url: h.callback_url, events: h.state === "active" ? h.events : [] });
        page_token = data.pagination?.next_page_token ?? undefined;
        if (!page_token) return found;
      }
    },
    create: async () => {
      const { data } = await call(ctx, "POST", "/webhook_subscriptions", { json: { ...scope, url: ask!.url, events: ask!.events, signing_key: secretOf(ctx) }, write: true });
      return { id: uuidOf(data.resource.uri) };
    },
    // Calendly changes nothing in place, and never shows the key a subscription signs with.
    update: async (h) => (h.url === ask!.url && sorted(h.events) === sorted(ask!.events) ? { id: h.id } : null),
    remove: (id) => call(ctx, "DELETE", `/webhook_subscriptions/${encodeURIComponent(id)}`),
    secretOnce: true,
    oneByUrl: true,
  };
};

export function secretOf(ctx: Ctx): string {
  const secret = connection(ctx).webhookSecret;
  if (!secret) throw new Error("the calendly connection has no webhookSecret field: a webhook without one can be forged");
  return secret;
}
