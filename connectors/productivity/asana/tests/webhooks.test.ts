// asana/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/asana/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/asana/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/asana/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/asana/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "asana",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { token: "fake-asana-token" },
  ask: { workspace: "w1", resource: "p1" },
  where: { workspace: "w1", resource: "p1" },
  signed: { by: "service", once: true },
  serve: (hooks, req, id) => {
    const show = (h: any) => ({ gid: h.id, target: h.url, resource: { gid: h.resource } });
    if (req.path === "/webhooks" && req.method === "GET") return Response.json({ data: hooks.filter((h) => h.resource === req.query.get("resource")).map(show), next_page: null });
    if (req.path === "/webhooks") {
      const h = { id: id(), url: req.body.data.target, resource: req.body.data.resource, secret: `asana-secret-${hooks.length}` };
      hooks.push(h);
      return Response.json({ data: show(h), "X-Hook-Secret": h.secret }, { status: 201 });
    }
    const h = hooks.find((h) => req.path === `/webhooks/${h.id}`);
    if (!h) return Response.json({ errors: [{ message: "webhook: Unknown object" }] }, { status: 404 });
    if (req.method === "DELETE") hooks.splice(hooks.indexOf(h), 1);
    else h.filters = req.body.data.filters;
    return Response.json({ data: req.method === "DELETE" ? {} : show(h) });
  },
});
