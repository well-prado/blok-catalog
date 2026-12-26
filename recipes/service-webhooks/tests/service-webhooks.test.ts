// The recipe ejected into a real app, run by hand as after a publish, against a fake Stripe that keeps its endpoints.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHmac } from "node:crypto";
import { join } from "node:path";
import { hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";
import { startFakeHttp } from "../../../kit/fake-http";

type Endpoint = { id: string; url: string; secret: string };
const BLOKCTL = Bun.env.BLOKCTL ?? Bun.which("blokctl")!;

describe.skipIf(!hasBlokctl)("service-webhooks", () => {
  let endpoints: Endpoint[] = [];
  let made = 0;
  const stripe = startFakeHttp((req) => {
    const show = ({ secret, ...h }: Endpoint) => ({ ...h, object: "webhook_endpoint" });
    const form = new URLSearchParams(typeof req.body === "string" ? req.body : "");
    if (req.path === "/v1/webhook_endpoints" && req.method === "GET") return Response.json({ object: "list", data: endpoints.map(show), has_more: false });
    if (req.path === "/v1/webhook_endpoints") {
      const h = { id: `we_${++made}`, url: form.get("url")!, secret: `whsec_${crypto.randomUUID()}` };
      endpoints.push(h);
      return Response.json({ ...show(h), secret: h.secret });
    }
    const h = endpoints.find((h) => req.path === `/v1/webhook_endpoints/${h.id}`);
    if (!h) return Response.json({ error: { code: "resource_missing", message: "No such endpoint" } }, { status: 404 });
    if (req.method === "DELETE") endpoints = endpoints.filter((x) => x !== h);
    else h.url = form.get("url")!;
    return Response.json({ ...show(h), deleted: req.method === "DELETE" });
  });

  let app: RecipeApp;
  const PRODUCTION = { BLOK_PUBLIC_URL: "https://app.example.com", BLOK_PUBLIC_ENVIRONMENT: "production" };
  beforeAll(async () => {
    app = await recipeApp("service-webhooks", {
      connections: {
        stripe: { provider: "stripe", fields: { secretKey: "sk_test_fake", apiBase: stripe.url } },
        "webhook-key": { provider: "secret", fields: { secret: "ab".repeat(32) } },
      },
      env: PRODUCTION,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    stripe.stop();
  });

  // What a person or a pipeline runs after a publish, in the environment the variables name.
  const publish = async (env: Record<string, string> = PRODUCTION) => {
    const run = Bun.spawn([BLOKCTL, "run", "workflows/service-webhooks/ensure@1", "--input", "{}"], { cwd: app.dir, env: { ...Bun.env, ...env }, stdout: "pipe", stderr: "pipe" });
    const [out, err] = [await new Response(run.stdout).text(), await new Response(run.stderr).text()];
    if ((await run.exited) !== 0) throw new Error(out + err);
    for (const h of endpoints) expect(out + err).not.toContain(h.secret);
    return out;
  };
  const notice = (secret: string, id: string) => {
    const body = JSON.stringify({ id, object: "event", type: "checkout.session.completed", created: 1, livemode: false, data: { object: { id: "cs_1" } } });
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
    return fetch(`${app.url}/webhooks/stripe`, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": `t=${t},v1=${v1}` }, body });
  };

  test("a notice that comes before there is a webhook is refused", async () => {
    expect((await notice("whsec_made_up", "evt_0")).status).toBe(401);
  });

  test("publishing twice leaves one, and its notices are checked with the secret Stripe gave", async () => {
    await publish();
    await publish();
    expect(endpoints.map((h) => h.url)).toEqual(["https://app.example.com/webhooks/stripe"]);
    expect((await notice(endpoints[0]!.secret, "evt_1")).status).toBe(200);
    expect((await notice(endpoints[0]!.secret, "evt_1")).status).toBe(200); // Stripe sends some twice
    expect((await notice("whsec_made_up", "evt_2")).status).toBe(401);
  });

  test("a preview on a copy of production's rows makes its own and leaves production's", async () => {
    const [production] = endpoints;
    await publish({ BLOK_PUBLIC_URL: "https://pr-12.example.com", BLOK_PUBLIC_ENVIRONMENT: "pr-12" });
    await publish({ BLOK_PUBLIC_URL: "https://pr-12.example.com", BLOK_PUBLIC_ENVIRONMENT: "pr-12" });
    expect(endpoints.map((h) => h.url)).toEqual(["https://app.example.com/webhooks/stripe", "https://pr-12.example.com/webhooks/stripe"]);
    expect(endpoints[0]).toEqual(production!);
  });

  test("a new domain moves the same webhook, with the same secret", async () => {
    const { id, secret } = endpoints[0]!;
    await publish({ ...PRODUCTION, BLOK_PUBLIC_URL: "https://new.example.com" });
    expect(endpoints).toHaveLength(2);
    expect(endpoints[0]).toEqual({ id, secret, url: "https://new.example.com/webhooks/stripe" });
    expect((await notice(secret, "evt_3")).status).toBe(200);
  });

  test("the secrets are nowhere in plain: not in the database, not in the log", async () => {
    const db = new Database(join(app.dir, ".blok/dev.sqlite"), { readonly: true });
    const tables = db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    const all = tables.map((t) => JSON.stringify(db.query(`SELECT * FROM "${t.name}"`).all())).join("\n");
    db.close();
    expect(all).toContain("https://new.example.com/webhooks/stripe");
    for (const h of endpoints) {
      expect(all).not.toContain(h.secret);
      expect(app.log()).not.toContain(h.secret);
    }
  });
});
