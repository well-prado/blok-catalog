// calcom/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/calcom/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/calcom/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/calcom/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/calcom/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "calcom",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { apiKey: "fake-cal-key", webhookSecret: "fake-signing" },
  ask: { events: ["BOOKING_CREATED"] },
  signed: { by: "us", field: "webhookSecret", at: (h) => h.secret },
  serve: (hooks, req, id) => {
    const show = (h: any) => ({ id: Number(h.id), subscriberUrl: h.url, triggers: h.events, active: h.active, secret: h.secret });
    const take = (b: any) => ({ url: b.subscriberUrl, events: b.triggers, active: b.active, secret: b.secret });
    const [, one] = req.path.match(/^\/v2\/webhooks(?:\/([^/]+))?$/) ?? [];
    if (!new RegExp("^\/v2\/webhooks(/|$)").test(req.path)) return Response.json({ message: "not found" }, { status: 404 });
    if (!one && req.method === "GET") return Response.json({ status: "success", data: hooks.map(show) });
    if (!one && req.method === "POST") {
      const h = { id: id(), ...take(req.body) };
      hooks.push(h);
      return Response.json({ status: "success", data: show(h) }, { status: 201 });
    }
    const h = hooks.find((h) => h.id === one);
    if (!h) return Response.json({ message: "not found" }, { status: 404 });
    if (req.method === "DELETE") {
      hooks.splice(hooks.indexOf(h), 1);
      return Response.json({ status: "success", data: show(h) });
    }
    if (req.method !== "PATCH") return new Response(null, { status: 405 });
    Object.assign(h, take(req.body));
    return Response.json({ status: "success", data: show(h) });
  },
});
