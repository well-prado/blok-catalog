// gitlab/ensure-webhook@1 and delete-webhook@1 against a fake that keeps webhooks as the public documentation shows them.
import { oneWebhook } from "../../../../kit/registration-tests";
import remove from "../nodes/v1/gitlab/delete-webhook/delete-webhook";
import removeContract from "../nodes/v1/gitlab/delete-webhook/delete-webhook.contract.json";
import ensure from "../nodes/v1/gitlab/ensure-webhook/ensure-webhook";
import ensureContract from "../nodes/v1/gitlab/ensure-webhook/ensure-webhook.contract.json";

oneWebhook({
  name: "gitlab",
  ensure,
  remove,
  contracts: { ensure: ensureContract, remove: removeContract },
  connection: { token: "fake-gitlab-token", webhookSecret: "fake-signing" },
  ask: { project: "acme/app", events: ["issues"] },
  where: { project: "acme/app" },
  signed: { by: "us", field: "webhookSecret", at: (h) => h.secret },
  serve: (hooks, req, id) => {
    const show = (h: any) => ({ id: Number(h.id), url: h.url, push_events: h.push, issues_events: h.issues });
    const take = (b: any) => ({ url: b.url, secret: b.token, push: b.push_events, issues: b.issues_events });
    const [, one] = req.path.match(/^\/api\/v4\/projects\/acme%2Fapp\/hooks(?:\/([^/]+))?$/) ?? [];
    if (!new RegExp("^\/api\/v4\/projects\/acme%2Fapp\/hooks(/|$)").test(req.path)) return Response.json({ message: "not found" }, { status: 404 });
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
