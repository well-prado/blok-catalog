// asaas/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/asaas/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/asaas/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/asaas/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/asaas/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "asaas",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { apiKey: "fake-asaas-key", webhookToken: "fake-webhook-token-of-32-characters" },
  ask: { events: ["PAYMENT_RECEIVED"], email: "ops@example.com" },
  signed: { by: "us", field: "webhookToken", at: (h) => h.secret },
  serve: (hooks, req, id) => {
    const show = (h: any) => ({ id: h.id, name: h.name, url: h.url, enabled: h.enabled, interrupted: h.interrupted, hasAuthToken: true, events: h.events });
    const take = (b: any) => ({ url: b.url, name: b.name, enabled: b.enabled, interrupted: b.interrupted, secret: b.authToken, events: b.events });
    const [, one] = req.path.match(/^\/webhooks(?:\/([^/]+))?$/) ?? [];
    if (!new RegExp("^\/webhooks(/|$)").test(req.path)) return Response.json({ message: "not found" }, { status: 404 });
    if (!one && req.method === "GET") return Response.json({ object: "list", hasMore: false, data: hooks.map(show) });
    if (!one && req.method === "POST") {
      const h = { id: id(), ...take(req.body) };
      hooks.push(h);
      return Response.json(show(h), { status: 200 });
    }
    const h = hooks.find((h) => h.id === one);
    if (!h) return Response.json({ message: "not found" }, { status: 404 });
    if (req.method === "DELETE") {
      hooks.splice(hooks.indexOf(h), 1);
      return Response.json({ deleted: true, id: h.id });
    }
    if (req.method !== "PUT") return new Response(null, { status: 405 });
    Object.assign(h, take(req.body));
    return Response.json(show(h));
  },
});
