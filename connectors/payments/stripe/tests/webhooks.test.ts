// stripe/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/stripe/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/stripe/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/stripe/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/stripe/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "stripe",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { secretKey: "fake-stripe-key" },
  ask: { events: ["checkout.session.completed"] },
  signed: { by: "service", once: true },
  serve: (hooks, req, id) => {
    const show = (h: any) => ({ id: h.id, object: "webhook_endpoint", url: h.url, status: "enabled" });
    const form = new URLSearchParams(typeof req.body === "string" ? req.body : "");
    // Stripe replays a key's first answer, and refuses the key with another request.
    if (req.method !== "GET" && !req.headers.get("idempotency-key")?.startsWith("run_1:")) return Response.json({ error: { message: "no key" } }, { status: 400 });
    if (req.path === "/v1/webhook_endpoints" && req.method === "GET") return Response.json({ object: "list", data: hooks.map(show), has_more: false });
    if (req.path === "/v1/webhook_endpoints") {
      const h = { id: id(), url: form.get("url")!, events: form.get("enabled_events[0]"), secret: `whsec_${hooks.length}_${Math.random()}` };
      hooks.push(h);
      return Response.json({ ...show(h), secret: h.secret });
    }
    const h = hooks.find((h) => req.path === `/v1/webhook_endpoints/${h.id}`);
    if (!h) return Response.json({ error: { type: "invalid_request_error", code: "resource_missing", message: "No such webhook endpoint" } }, { status: 404 });
    if (req.method === "DELETE") {
      hooks.splice(hooks.indexOf(h), 1);
      return Response.json({ id: h.id, object: "webhook_endpoint", deleted: true });
    }
    h.url = form.get("url")!;
    return Response.json(show(h));
  },
});
