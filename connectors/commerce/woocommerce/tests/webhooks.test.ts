// woocommerce/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/woocommerce/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/woocommerce/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/woocommerce/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/woocommerce/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "woocommerce",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { consumerKey: "fake-ck", consumerSecret: "fake-cs", webhookSecret: "fake-signing" },
  base: "siteUrl",
  ask: { topic: "order.created" },
  where: { topic: "order.created" },
  signed: { by: "us", field: "webhookSecret", at: (h) => h.secret },
  serve: (hooks, req, id) => {
    const show = (h: any) => ({ id: Number(h.id), topic: h.topic, delivery_url: h.url, status: h.status });
    const take = (b: any) => ({ url: b.delivery_url, topic: b.topic, secret: b.secret, status: b.status });
    const [, one] = req.path.match(/^\/wp-json\/wc\/v3\/webhooks(?:\/([^/]+))?$/) ?? [];
    if (!new RegExp("^\/wp-json\/wc\/v3\/webhooks(/|$)").test(req.path)) return Response.json({ message: "not found" }, { status: 404 });
    if (!one && req.method === "GET") return Response.json(hooks.map(show));
    if (!one && req.method === "POST") {
      const h = { id: id(), ...take(req.body) };
      hooks.push(h);
      return Response.json(show(h), { status: 201 });
    }
    const h = hooks.find((h) => h.id === one);
    if (!h) return Response.json({ message: "not found" }, { status: 404 });
    if (req.method === "DELETE") {
      hooks.splice(hooks.indexOf(h), 1);
      return new Response(null, { status: 204 });
    }
    if (req.method !== "PUT") return new Response(null, { status: 405 });
    Object.assign(h, take(req.body));
    return Response.json(show(h));
  },
});
