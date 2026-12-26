// paypal/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/paypal/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/paypal/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/paypal/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/paypal/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "paypal",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { clientId: "fake-client", clientSecret: "fake-client-secret" },
  ask: { events: ["PAYMENT.CAPTURE.COMPLETED"] },
  signed: { by: "none" },
  serve: (hooks, req, id) => {
    const show = (h: any) => ({ id: h.id, url: h.url, event_types: h.events.map((name: string) => ({ name, status: "ENABLED" })) });
    if (req.path === "/v1/oauth2/token") return Response.json({ access_token: "A21", expires_in: 1 });
    if (req.path === "/v1/notifications/webhooks" && req.method === "GET") return Response.json({ webhooks: hooks.map(show) });
    if (req.path === "/v1/notifications/webhooks") {
      if (hooks.some((h) => h.url === req.body.url)) return Response.json({ name: "WEBHOOK_URL_ALREADY_EXISTS", message: "Webhook URL already exists" }, { status: 400 });
      const h = { id: id(), url: req.body.url, events: req.body.event_types.map((e: any) => e.name) };
      hooks.push(h);
      return Response.json(show(h), { status: 201 });
    }
    const h = hooks.find((h) => req.path === `/v1/notifications/webhooks/${h.id}`);
    if (!h) return Response.json({ name: "INVALID_RESOURCE_ID", message: "Resource id is invalid" }, { status: 404 });
    if (req.method === "DELETE") {
      hooks.splice(hooks.indexOf(h), 1);
      return new Response(null, { status: 204 });
    }
    for (const { op, path, value } of req.body) {
      const same = path === "/url" ? value === h.url : JSON.stringify(value.map((e: any) => e.name)) === JSON.stringify(h.events);
      if (op !== "replace" || same) return Response.json({ name: "WEBHOOK_PATCH_REQUEST_NO_CHANGE", message: "No change" }, { status: 400 });
      if (path === "/url") h.url = value;
      else h.events = value.map((e: any) => e.name);
    }
    return Response.json(show(h));
  },
});
