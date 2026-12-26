// clickup/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/clickup/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/clickup/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/clickup/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/clickup/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "clickup",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { token: "fake-clickup-token" },
  ask: { teamId: "108", events: ["taskCreated"] },
  where: { teamId: "108" },
  signed: { by: "service", once: false },
  serve: (hooks, req, id) => {
    const place = ["space_id", "folder_id", "list_id", "task_id"];
    const show = (h: any) => ({ id: h.id, endpoint: h.url, events: h.events, secret: h.secret, ...Object.fromEntries(place.map((k) => [k, h[k] ?? null])) });
    if (req.path === "/team/108/webhook" && req.method === "GET") return Response.json({ webhooks: hooks.map(show) });
    if (req.path === "/team/108/webhook") {
      const { endpoint: url, ...rest } = req.body;
      const h = { id: id(), url, secret: `clickup-secret-${hooks.length}`, ...rest };
      hooks.push(h);
      return Response.json({ id: h.id, webhook: show(h) });
    }
    const h = hooks.find((h) => req.path === `/webhook/${h.id}`);
    if (!h) return Response.json({ err: "Webhook not found" }, { status: 404 });
    if (req.method === "DELETE") {
      hooks.splice(hooks.indexOf(h), 1);
      return Response.json({});
    }
    Object.assign(h, { url: req.body.endpoint, events: req.body.events });
    return Response.json({ id: h.id, webhook: show(h) });
  },
});
