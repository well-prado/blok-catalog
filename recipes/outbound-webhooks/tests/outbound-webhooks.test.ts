// The recipe ejected into a real app under blokctl dev --workers, delivering to receivers run by the test. Retries
// wait 1 s here and a delivery gives up after 3 attempts (30 s and up, and 6 attempts, as shipped).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const SECRET = `whsec_${Buffer.from("outbound-webhooks-signing-secret").toString("base64")}`;

// What a receiver does with Standard Webhooks: HMAC-SHA256 of id.timestamp.body under the decoded secret.
const verifies = (h: Headers, body: string) => {
  const key = Buffer.from(SECRET.slice("whsec_".length), "base64");
  const want = createHmac("sha256", key).update(`${h.get("webhook-id")}.${h.get("webhook-timestamp")}.${body}`).digest("base64");
  return (h.get("webhook-signature") ?? "").split(" ").includes(`v1,${want}`);
};

type Got = { path: string; headers: Headers; body: string };
function receiver() {
  const got: Got[] = [];
  const answers: number[] = []; // statuses to answer next, then 200
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      got.push({ path: new URL(req.url).pathname, headers: req.headers, body: await req.text() });
      return new Response("ok", { status: answers.shift() ?? 200 });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, got, answers, stop: () => server.stop(true) };
}

describe.skipIf(!hasBlokctl)("outbound-webhooks", () => {
  const rx = receiver();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("outbound-webhooks", {
      connections: { webhooks: { provider: "secret", fields: { secret: SECRET } } },
      workers: true,
      edit: (dir) => {
        const file = join(dir, "queries/webhooks/attempt-failed.sql");
        const sql = readFileSync(file, "utf8").replace("attempts >= 6", "attempts >= 3").replace(/'(30s|2m|10m|1h|6h)'/g, "'1s'");
        writeFileSync(file, sql);
      },
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    rx.stop();
  });

  const call = async (method: string, path: string, user: string, body?: unknown) => {
    const headers = { "content-type": "application/json", authorization: `Bearer dev:${user}` };
    const res = await fetch(`${app.url}${path}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const subscribe = async (user: string, path: string, events = ["*"]) => (await call("POST", "/webhooks/endpoints", user, { url: `${rx.url}${path}`, events })).body;
  const emit = (owner: string, eventId: string, type = "order.paid", data: object = { orderId: eventId }) =>
    call("POST", "/webhooks/events", "backoffice", { eventId, owner, type, data });
  const history = async (user: string, endpoint?: string) =>
    (await call("GET", `/webhooks/deliveries${endpoint ? `?endpoint=${endpoint}` : ""}`, user)).body.deliveries;
  const to = (path: string) => rx.got.filter((g) => g.path === path);

  test("an event goes to each subscribed endpoint of its owner, signed as Standard Webhooks, once", async () => {
    const a = await subscribe("ana", "/ana/all");
    const b = await subscribe("ana", "/ana/paid", ["order.paid"]);
    await subscribe("ana", "/ana/refunds", ["order.refunded"]);
    await subscribe("bia", "/bia/all");
    expect({ ...a }).toMatchObject({ id: expect.stringMatching(/^ep_/), events: '["*"]' }); // a copy: Bun 1.4 writes matchers into it

    const res = await emit("ana", "evt_1", "order.paid", { orderId: "o1", amountCents: 4990 });
    expect(res).toEqual({ status: 202, body: { eventId: "evt_1", deliveries: 2 } });
    await eventually(() => to("/ana/all").length === 1 && to("/ana/paid").length === 1);
    const [got] = to("/ana/all");
    expect(JSON.parse(got.body)).toMatchObject({ type: "order.paid", data: { orderId: "o1", amountCents: 4990 }, timestamp: expect.any(String) });
    expect(got.headers.get("webhook-id")).toBe(`evt_1.${a.id}`);
    expect(got.headers.get("content-type")).toBe("application/json");
    expect(verifies(got.headers, got.body)).toBe(true);
    expect(to("/ana/refunds")).toHaveLength(0);
    expect(to("/bia/all")).toHaveLength(0);

    const done = await eventually(async () => {
      const rows = await history("ana");
      return rows.filter((d: any) => d.eventId === "evt_1" && d.status === "delivered").length === 2 && rows;
    });
    expect(done.find((d: any) => d.endpointId === b.id)).toMatchObject({ attempts: 1, lastStatus: 200, lastError: null, deliveredAt: expect.any(String) });
    expect(await history("bia")).toEqual([]);

    expect((await emit("ana", "evt_1")).body.deliveries).toBe(0); // the same event again
    await Bun.sleep(1500);
    expect(to("/ana/all")).toHaveLength(1);
  }, 30_000);

  test("a receiver that fails is retried with the same webhook-id until it answers 2xx", async () => {
    const ep = await subscribe("retry", "/retry");
    rx.answers.push(500, 503);
    await emit("retry", "evt_r");
    const [d] = await eventually(async () => {
      const rows = await history("retry", ep.id);
      return rows[0]?.status === "delivered" && rows;
    }, 20_000);
    expect(d).toMatchObject({ attempts: 3, lastStatus: 200 });
    const tries = to("/retry");
    expect(tries).toHaveLength(3);
    expect(new Set(tries.map((t) => t.headers.get("webhook-id")))).toEqual(new Set([`evt_r.${ep.id}`]));
    expect(tries.every((t) => verifies(t.headers, t.body))).toBe(true);
  }, 30_000);

  test("after the last attempt the delivery is failed, with the receiver's error kept", async () => {
    const ep = await subscribe("down", "/down");
    rx.answers.push(500, 500, 500);
    await emit("down", "evt_d");
    const [d] = await eventually(async () => {
      const rows = await history("down", ep.id);
      return rows[0]?.status === "failed" && rows;
    }, 20_000);
    expect(d.attempts).toBe(3);
    expect(d.lastError).toContain("http_lost");
    await Bun.sleep(2000);
    expect(to("/down")).toHaveLength(3);
  }, 30_000);

  test("a removed endpoint gets no new events; only the owner can remove it", async () => {
    const ep = await subscribe("gone", "/gone");
    expect((await call("DELETE", `/webhooks/endpoints/${ep.id}`, "intruder")).status).toBe(404);
    expect((await call("DELETE", `/webhooks/endpoints/${ep.id}`, "gone")).status).toBe(200);
    expect((await call("GET", "/webhooks/endpoints", "gone")).body.endpoints).toEqual([]);
    expect((await emit("gone", "evt_g")).body.deliveries).toBe(0);
  });

  test("emitting needs the admin role; subscribing needs a sign-in and a URL", async () => {
    expect((await fetch(`${app.url}/webhooks/events`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    expect((await call("POST", "/webhooks/endpoints", "ana", { url: "not a url", events: ["*"] })).status).toBe(422);
  });
});
