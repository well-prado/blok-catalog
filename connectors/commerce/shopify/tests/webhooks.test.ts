// shopify/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/shopify/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/shopify/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/shopify/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/shopify/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "shopify",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { shop: "acme.myshopify.com", accessToken: "fake-shopify-token" },
  ask: { topic: "ORDERS_CREATE" },
  where: { topic: "ORDERS_CREATE" },
  signed: { by: "none" },
  serve: (hooks, req, id) => {
    const { query, variables } = req.body;
    const answer = (field: string, value: unknown) => Response.json({ data: { [field]: value } });
    if (/webhookSubscriptions\(/.test(query)) return answer("webhookSubscriptions", { nodes: hooks.filter((h) => variables.topics.includes(h.topic)).map((h) => ({ id: h.id, uri: h.url })), pageInfo: { hasNextPage: false, endCursor: null } });
    if (/webhookSubscriptionCreate\(/.test(query)) {
      const { uri } = variables.webhookSubscription;
      if (hooks.some((h) => h.url === uri && h.topic === variables.topic)) return answer("webhookSubscriptionCreate", { webhookSubscription: null, userErrors: [{ field: ["webhookSubscription", "uri"], message: "Address for this topic has already been taken" }] });
      const h = { id: `gid://shopify/WebhookSubscription/${id()}`, url: uri, topic: variables.topic };
      hooks.push(h);
      return answer("webhookSubscriptionCreate", { webhookSubscription: { id: h.id }, userErrors: [] });
    }
    const h = hooks.find((h) => h.id === variables.id);
    const field = /webhookSubscriptionDelete\(/.test(query) ? "webhookSubscriptionDelete" : "webhookSubscriptionUpdate";
    if (!h) return answer(field, { userErrors: [{ field: ["id"], message: "Webhook subscription does not exist" }] });
    if (field === "webhookSubscriptionDelete") hooks.splice(hooks.indexOf(h), 1);
    else h.url = variables.webhookSubscription.uri;
    return answer(field, { webhookSubscription: { id: h.id }, deletedWebhookSubscriptionId: h.id, userErrors: [] });
  },
});
