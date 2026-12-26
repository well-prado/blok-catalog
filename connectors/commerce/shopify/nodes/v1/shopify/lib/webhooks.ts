// The store's webhook subscriptions made through the API, as ensure-webhook@1 and delete-webhook@1 read and write them.
// One subscription has one topic. Those of a shopify.app.toml are not here: Shopify keeps them itself.
import { type Ctx, fail, graphql } from "./client.ts";
import type { Service } from "./registration.ts";

const LIST = `query($topics: [WebhookSubscriptionTopic!], $after: String) {
  webhookSubscriptions(first: 100, topics: $topics, after: $after) { nodes { id uri } pageInfo { hasNextPage endCursor } }
}`;
const CREATE = `mutation($topic: WebhookSubscriptionTopic!, $webhookSubscription: WebhookSubscriptionInput!) {
  webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) { webhookSubscription { id } userErrors { field message } }
}`;
const UPDATE = `mutation($id: ID!, $webhookSubscription: WebhookSubscriptionInput!) {
  webhookSubscriptionUpdate(id: $id, webhookSubscription: $webhookSubscription) { webhookSubscription { id } userErrors { field message } }
}`;
const DELETE = "mutation($id: ID!) { webhookSubscriptionDelete(id: $id) { deletedWebhookSubscriptionId userErrors { field message } } }";

// A subscription that is not there comes back as a userError, not as a 404.
const done = (answer: any): any => {
  const said = (answer?.userErrors ?? []).map((u: any) => u.message).join("; ");
  if (said) throw fail(/not exist|not found|invalid id/i.test(said) ? "not_found" : "invalid_input", said);
  return answer;
};

export const webhooks = (ctx: Ctx, topic: string, ask?: { url: string; filter?: string }): Service => {
  return {
    list: async () => {
      const found: { id: string; url: string }[] = [];
      for (let after: string | null = null; ; ) {
        const page: any = (await graphql(ctx, LIST, { topics: [topic], after })).webhookSubscriptions;
        for (const h of page.nodes) found.push({ id: h.id, url: h.uri });
        if (!page.pageInfo.hasNextPage) return found;
        after = page.pageInfo.endCursor;
      }
    },
    create: async () => ({ id: done((await graphql(ctx, CREATE, { topic, webhookSubscription: { uri: ask!.url, filter: ask!.filter } }, true)).webhookSubscriptionCreate).webhookSubscription.id }),
    update: async (h) => ({ id: done((await graphql(ctx, UPDATE, { id: h.id, webhookSubscription: { uri: ask!.url, filter: ask!.filter ?? null } }, true)).webhookSubscriptionUpdate).webhookSubscription.id }),
    remove: async (id) => done((await graphql(ctx, DELETE, { id }, true)).webhookSubscriptionDelete),
  };
};
