// github/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/github/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/github/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/github/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/github/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "github",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { token: "fake-github-token", webhookSecret: "fake-signing" },
  ask: { owner: "acme", repo: "app", events: ["issues"] },
  where: { owner: "acme", repo: "app" },
  signed: { by: "us", field: "webhookSecret", at: (h) => h.secret },
  serve: (hooks, req, id) => {
    const show = (h: any) => ({ id: Number(h.id), events: h.events, active: h.active, config: { url: h.url, content_type: h.type, secret: h.secret && "********" } });
    const take = (b: any) => ({ url: b.config.url, type: b.config.content_type, secret: b.config.secret, events: b.events, active: b.active });
    const [, one] = req.path.match(/^\/repos\/acme\/app\/hooks(?:\/([^/]+))?$/) ?? [];
    if (!new RegExp("^\/repos\/acme\/app\/hooks(/|$)").test(req.path)) return Response.json({ message: "not found" }, { status: 404 });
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
    if (req.method !== "PATCH") return new Response(null, { status: 405 });
    Object.assign(h, take(req.body));
    return Response.json(show(h));
  },
});
