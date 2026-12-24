// The nats nodes against a real nats-server in Docker (fake/server.ts): one test per behaviour the contracts promise.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { AckPolicy, DiscardPolicy, jetstreamManager } from "@nats-io/jetstream";
import { Kvm } from "@nats-io/kv";
import { headers, type NatsConnection } from "@nats-io/transport-node";
import { PASSWORD, startNats } from "../fake/server";
import deleteKey from "../nodes/v1/nats/delete-key/delete-key";
import getKey from "../nodes/v1/nats/get-key/get-key";
import listKeys from "../nodes/v1/nats/list-keys/list-keys";
import listen from "../nodes/v1/nats/listen/listen";
import listenContract from "../nodes/v1/nats/listen/listen.contract.json";
import publish from "../nodes/v1/nats/publish/publish";
import publishContract from "../nodes/v1/nats/publish/publish.contract.json";
import store from "../nodes/v1/nats/publish-to-stream/publish-to-stream";
import storeContract from "../nodes/v1/nats/publish-to-stream/publish-to-stream.contract.json";
import request from "../nodes/v1/nats/request/request";
import requestContract from "../nodes/v1/nats/request/request.contract.json";
import setKey from "../nodes/v1/nats/set-key/set-key";
import setContract from "../nodes/v1/nats/set-key/set-key.contract.json";

let server: Awaited<ReturnType<typeof startNats>>;
let nc: NatsConnection;
let jsm: Awaited<ReturnType<typeof jetstreamManager>>;
beforeAll(async () => {
  server = await startNats();
  nc = await server.open();
  jsm = await jetstreamManager(nc);
  await jsm.streams.add({ name: "ORDERS", subjects: ["orders.>"] });
  await new Kvm(nc).create("settings", { history: 5 });
}, 60_000);
afterAll(async () => {
  await nc?.close();
  server?.stop();
});

const ctx = (over: object = {}, conn: object = {}) => ({ stepKey: `run_${crypto.randomUUID()}:send`, stepStarts: 1, connections: { nats: { ...server.conn, ...conn } }, ...over });
async function code(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(PASSWORD);
  return e.code as string;
}
const DEAD = { url: "nats://127.0.0.1:9" };

describe("nats/publish@1", () => {
  test("text as it is, the rest as JSON, bytes, and headers", async () => {
    const got: unknown[] = [];
    nc.subscribe("home.>", { callback: (_e, m) => void got.push([m.subject, m.string(), m.headers?.get("kind") ?? null]) });
    await nc.flush();
    expect(await publish({ subject: "home.a", message: "on", headers: { kind: "x" } }, ctx())).toEqual({ status: "sent" });
    await publish({ subject: "home.b", message: { on: true } }, ctx());
    await publish({ subject: "home.c", contentBase64: "b2k=" }, ctx());
    expect(await publish({ subject: "home.d", message: "x" }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_sent" });
    expect(await publish({ subject: "home.e", message: "again", atLeastOnce: true }, ctx({ stepStarts: 2 }))).toEqual({ status: "sent" });
    await nc.flush();
    expect(got).toEqual([["home.a", "on", "x"], ["home.b", '{"on":true}', null], ["home.c", "oi", null], ["home.e", "again", null]]);
  });

  test("refusals", async () => {
    const go = (input: any, conn = {}) => code(publish({ message: "x", ...input }, ctx({}, conn)), publishContract);
    expect(await go({ subject: "home.*" })).toBe("invalid_input");
    expect(await go({ subject: "home", headers: { "a:b": "x" } })).toBe("invalid_input");
    expect(await go({ subject: "home", message: "x".repeat(1_100_000) })).toBe("invalid_input");
    expect(await go({ subject: "secret.x" })).toBe("forbidden");
    expect(await go({ subject: "home" }, { password: "wrong-one" })).toBe("unauthorized");
    expect(await go({ subject: "home" }, DEAD)).toBe("nats_not_sent");
    const e: any = await publish({ subject: "a", message: "x" }, ctx({}, { url: "nats://a:secret-pw@b" })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(e.message).not.toContain("secret-pw");
  });
});

describe("nats/publish-to-stream@1", () => {
  test("stores it once, also when the step starts again", async () => {
    const again = ctx();
    const first = await store({ subject: "orders.new", message: { id: 1 } }, again);
    expect(first).toEqual({ stream: "ORDERS", sequence: expect.any(Number), duplicate: false });
    expect(await store({ subject: "orders.new", message: { id: 1 } }, { ...again, stepStarts: 2 })).toEqual({ ...first, duplicate: true });
    expect(await store({ subject: "orders.new", message: "x", id: "mine", stream: "ORDERS" }, ctx())).toMatchObject({ sequence: first.sequence + 1 });
    expect(await store({ subject: "orders.new", message: "x", id: "mine" }, ctx())).toMatchObject({ duplicate: true });
  });

  test("refusals: no stream, another stream, a full one, a message over its limit", async () => {
    await jsm.streams.add({ name: "SMALL", subjects: ["small"], max_msgs: 1, discard: DiscardPolicy.New, max_msg_size: 100 });
    const go = (input: any, conn = {}) => code(store({ message: "x", ...input }, ctx({}, conn)), storeContract);
    expect(await go({ subject: "nobody" })).toBe("not_found");
    expect(await go({ subject: "orders.new", stream: "OTHER" })).toBe("conflict");
    expect(await go({ subject: "small", message: "x".repeat(200) })).toBe("invalid_input");
    await store({ subject: "small", message: "1" }, ctx());
    expect(await go({ subject: "small" })).toBe("quota_exceeded");
    expect(await go({ subject: "secret.x" })).toBe("forbidden");
    expect(await go({ subject: "orders.new" }, DEAD)).toBe("upstream_unavailable");
  });
});

describe("nats/request@1", () => {
  test("the reply, a refusal of the service, silence and nobody there", async () => {
    let asked = 0;
    nc.subscribe("math.double", { callback: (_e, m) => void (asked++, m.respond(JSON.stringify(m.json<number>() * 2))) });
    nc.subscribe("math.fail", {
      callback: (_e, m) => {
        const h = headers();
        h.set("Nats-Service-Error", "no such number");
        h.set("Nats-Service-Error-Code", "404");
        m.respond("", { headers: h });
      },
    });
    nc.subscribe("math.quiet", { callback: () => {} });
    await nc.flush();
    const go = (input: any, conn = {}) => code(request({ message: 1, ...input }, ctx({}, conn)), requestContract);
    expect(await request({ subject: "math.double", message: 21, replyFormat: "json" }, ctx())).toEqual({ status: "replied", reply: 42, headers: {} });
    expect(await request({ subject: "math.double", message: 21 }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_sent", reply: null, headers: {} });
    expect(await request({ subject: "math.double", message: 2, atLeastOnce: true }, ctx({ stepStarts: 2 }))).toMatchObject({ reply: "4" });
    expect(asked).toBe(2);
    expect(await go({ subject: "math.fail" })).toBe("provider_rejected");
    expect(await go({ subject: "math.quiet", waitMs: 200 })).toBe("timeout");
    expect(await go({ subject: "math.nobody" })).toBe("nats_not_sent");
    expect(await go({ subject: "secret.x" })).toBe("forbidden");
    expect(await go({ subject: "math.double" }, DEAD)).toBe("nats_not_sent");
  });
});

describe("the key-value nodes", () => {
  const at = (key: string) => ({ bucket: "settings", key });

  test("write, read, list and delete", async () => {
    const { revision } = await setKey({ ...at("a.theme"), value: { dark: true } }, ctx());
    expect(await getKey({ ...at("a.theme"), format: "json" }, ctx())).toEqual({ found: true, value: { dark: true }, revision, updatedAt: expect.stringMatching(/^20..-.*Z$/) });
    await setKey({ ...at("a.lang"), contentBase64: "cHQ=" }, ctx());
    await setKey({ ...at("b"), value: "x" }, ctx());
    expect(await listKeys({ bucket: "settings", filter: "a.*" }, ctx())).toEqual({ keys: ["a.lang", "a.theme"], more: false });
    expect(await listKeys({ bucket: "settings", limit: 2 }, ctx())).toEqual({ keys: ["a.lang", "a.theme"], more: true });
    expect(await deleteKey(at("b"), ctx())).toEqual({ status: "deleted" });
    expect(await deleteKey(at("b"), ctx())).toEqual({ status: "not_found" });
    expect(await getKey(at("b"), ctx())).toEqual({ found: false, value: null, revision: null, updatedAt: null });
    expect(await deleteKey({ ...at("a.lang"), purge: true }, ctx())).toEqual({ status: "deleted" });
    expect(await listKeys({ bucket: "settings" }, ctx())).toEqual({ keys: ["a.theme"], more: false });
  });

  test("ifRevision: only when it is new, or still what was read", async () => {
    const go = (input: any, conn = {}) => code(setKey({ ...at("lock"), value: "x", ...input }, ctx({}, conn)), setContract);
    const { revision } = await setKey({ ...at("lock"), value: "me", ifRevision: 0 }, ctx());
    expect(await go({ ifRevision: 0 })).toBe("conflict");
    const next = await setKey({ ...at("lock"), value: "you", ifRevision: revision }, ctx());
    expect(await go({ ifRevision: revision })).toBe("conflict");
    // The same step again, its first answer lost.
    expect(await setKey({ ...at("lock"), value: "you", ifRevision: revision }, ctx({ stepStarts: 2 }))).toEqual(next);
    await deleteKey(at("lock"), ctx());
    expect((await setKey({ ...at("lock"), value: "me", ifRevision: 0 }, ctx())).revision).toBeGreaterThan(next.revision);
    expect(await go({ bucket: "none" })).toBe("not_found");
    expect(await go({ key: "a..b" })).toBe("invalid_input");
    expect(await go({}, DEAD)).toBe("upstream_unavailable");
  });

  test("a bucket that does not exist", async () => {
    expect(await code(getKey({ bucket: "none", key: "a" }, ctx()), setContract)).toBe("not_found");
    expect(await code(listKeys({ bucket: "none" }, ctx()), setContract)).toBe("not_found");
    expect(await code(deleteKey({ bucket: "none", key: "a" }, ctx()), setContract)).toBe("not_found");
  });
});

describe("nats/listen@1", () => {
  // A host's ctx.deliver: drops an id it has; `lose` fails that store, as a crash before it.
  const host = (conn = {}) => {
    const state = { got: [] as any[], lose: 0 };
    let calls = 0;
    const deliver = async (messages: any[]) => {
      if (messages.length && ++calls === state.lose) throw Object.assign(new Error("gone"), { code: "source_lost" });
      for (const m of messages) if (!state.got.some((g) => g.id === m.id)) state.got.push(m);
      return messages.length;
    };
    const run = (input: any, listenMs = 400) => listen(input, { ...ctx({}, conn), deliver, listenMs } as any);
    return { state, run, seen: () => state.got.map((m) => m.value.value) };
  };
  const stream = async (name: string) => void (await jsm.streams.add({ name, subjects: [`${name.toLowerCase()}.>`] }));

  test("hears what was there, what comes, and what was sent while it was away, each once", async () => {
    await stream("L1");
    const send = (n: number) => store({ subject: `l1.a${n}`, message: { n }, headers: { kind: "x" } }, ctx());
    const input = { stream: "L1", consumer: "app", format: "json" };
    const { state, run, seen } = host();
    await send(1);
    const first = run(input);
    await Bun.sleep(200);
    await send(2);
    await first;
    await send(3);
    await run(input);
    await run(input);
    expect(seen()).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
    expect(state.got[0]).toMatchObject({ key: "l1.a1", value: { subject: "l1.a1", sequence: 1, headers: { kind: "x" }, publishedAt: expect.stringMatching(/Z$/) } });
    expect((await jsm.consumers.info("L1", "app")).num_ack_pending).toBe(0);
  });

  test("from latest, and a change of subjects", async () => {
    await stream("L2");
    const send = (subject: string, message: string) => store({ subject, message }, ctx());
    const { run, seen } = host();
    await send("l2.a", "old");
    await run({ stream: "L2", consumer: "app", from: "latest", subjects: ["l2.a"] });
    await send("l2.a", "1");
    await send("l2.b", "not asked");
    await run({ stream: "L2", consumer: "app", from: "latest", subjects: ["l2.a"] });
    await run({ stream: "L2", consumer: "app", from: "latest", subjects: ["l2.c", "l2.b"] });
    await send("l2.a", "no more");
    await send("l2.c", "2");
    await run({ stream: "L2", consumer: "app", from: "latest", subjects: ["l2.b", "l2.c"] });
    expect(seen()).toEqual(["1", "2"]);
  });

  test("a message that was not stored comes again; many lose and repeat none when a call ends in the middle", async () => {
    await stream("L3");
    const { state, run, seen } = host();
    state.lose = 2;
    await jsm.consumers.add("L3", { durable_name: "app", ack_policy: AckPolicy.Explicit, ack_wait: 1_000_000_000 });
    const sending = (async () => {
      for (let i = 0; i < 500; i++) await jsm.jetstream().publish("l3.x", String(i));
    })();
    expect((await run({ stream: "L3", consumer: "app" }, 2_000).catch((e: any) => e)).code).toBe("source_lost");
    for (let i = 0; i < 8; i++) await run({ stream: "L3", consumer: "app" }, 30);
    await sending;
    await run({ stream: "L3", consumer: "app" }, 2_500);
    expect(seen().map(Number).sort((a, b) => a - b)).toEqual(Array.from({ length: 500 }, (_, i) => i));
  }, 20_000);

  test("refusals: no stream, a consumer of another kind, one deleted while it listens, a wrong password", async () => {
    await stream("L4");
    await jsm.consumers.add("L4", { durable_name: "other", ack_policy: AckPolicy.None });
    const go = (input: any, conn = {}, ms = 5_000) => code(host(conn).run({ stream: "L4", consumer: "app", ...input }, ms), listenContract);
    expect(await go({ stream: "NONE" })).toBe("not_found");
    expect(await go({ consumer: "other" })).toBe("conflict");
    const running = go({ consumer: "gone" }, {}, 15_000);
    await Bun.sleep(300);
    await jsm.consumers.delete("L4", "gone");
    expect(await running).toBe("not_found");
    expect(await go({}, { password: "wrong" })).toBe("unauthorized");
    expect(await go({}, DEAD)).toBe("upstream_unavailable");
  }, 30_000);

  test("the server goes away while it listens", async () => {
    const other = await startNats();
    try {
      const js = await jetstreamManager(await other.open());
      await js.streams.add({ name: "L5", subjects: ["l5"] });
      const running = code(host(other.conn).run({ stream: "L5", consumer: "app" }, 15_000), listenContract);
      await Bun.sleep(300);
      other.stop();
      expect(await running).toBe("upstream_unavailable");
    } finally {
      other.stop();
    }
  }, 30_000);
});
