// trello/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/trello/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/trello/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/trello/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/trello/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "trello",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { key: "fake-trello-key", token: "fake-trello-token" },
  ask: { modelId: "b1" },
  where: { modelId: "b1" },
  signed: { by: "none" },
  serve: (hooks, req, id) => {
    const show = (h: any) => ({ id: h.id, idModel: h.model, callbackURL: h.url, active: true });
    if (req.path === "/1/tokens/fake-trello-token/webhooks") return Response.json(hooks.map(show));
    if (req.path === "/1/webhooks" && req.method === "POST") {
      // Trello refuses a second webhook of one model at one address.
      if (hooks.some((h) => h.url === req.body.callbackURL && h.model === req.body.idModel)) return new Response("A webhook with that callback, model, and token already exists", { status: 400 });
      const h = { id: id(), url: req.body.callbackURL, model: req.body.idModel };
      hooks.push(h);
      return Response.json(show(h));
    }
    const h = hooks.find((h) => req.path === `/1/webhooks/${h.id}`);
    if (!h) return new Response("The requested resource was not found.", { status: 404 });
    if (req.method === "DELETE") hooks.splice(hooks.indexOf(h), 1);
    else h.url = req.body.callbackURL;
    return Response.json(show(h));
  },
});
