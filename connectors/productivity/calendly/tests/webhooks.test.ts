// calendly/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/calendly/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/calendly/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/calendly/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/calendly/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "calendly",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { token: "fake-calendly-token", webhookSecret: "fake-signing" },
  ask: { events: ["invitee.created"] },
  signed: { by: "us", field: "webhookSecret", at: (h) => h.secret },
  serve: (hooks, req, id) => {
    const show = (h: any) => ({ uri: `https://api.calendly.com/webhook_subscriptions/${h.id}`, callback_url: h.url, events: h.events, state: "active" });
    if (req.path === "/users/me") return Response.json({ resource: { uri: "https://api.calendly.com/users/U1", current_organization: "https://api.calendly.com/organizations/O1" } });
    if (req.path === "/webhook_subscriptions" && req.method === "GET") {
      if (req.query.get("scope") !== "user" || !req.query.get("user") || !req.query.get("organization")) return Response.json({ message: "scope" }, { status: 400 });
      return Response.json({ collection: hooks.map(show), pagination: { next_page_token: null } });
    }
    if (req.path === "/webhook_subscriptions") {
      if (hooks.some((h) => h.url === req.body.url)) return Response.json({ title: "Already Exists", message: "Hook with this url already exists" }, { status: 409 });
      const h = { id: id(), url: req.body.url, events: req.body.events, secret: req.body.signing_key };
      hooks.push(h);
      return Response.json({ resource: show(h) }, { status: 201 });
    }
    const h = hooks.find((h) => req.path === `/webhook_subscriptions/${h.id}`);
    if (!h || req.method !== "DELETE") return Response.json({ message: "not found" }, { status: 404 });
    hooks.splice(hooks.indexOf(h), 1);
    return new Response(null, { status: 204 });
  },
});
