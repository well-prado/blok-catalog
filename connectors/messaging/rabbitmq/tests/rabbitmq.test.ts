// The rabbitmq nodes against a real rabbitmq:4 in Docker (fake/server.ts): one test per promised behaviour.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import amqp, { type Channel } from "amqplib";
import { PASSWORD, startRabbit } from "../fake/server";
import getContract from "../nodes/v1/rabbitmq/get-messages/get-messages.contract.json";
import publishContract from "../nodes/v1/rabbitmq/publish/publish.contract.json";
import listenContract from "../nodes/v1/rabbitmq/listen/listen.contract.json";
import listen from "../nodes/v1/rabbitmq/listen/listen";
import getMessages from "../nodes/v1/rabbitmq/get-messages/get-messages";
import publish from "../nodes/v1/rabbitmq/publish/publish";

let server: Awaited<ReturnType<typeof startRabbit>>;
let admin: Channel;
beforeAll(async () => {
  server = await startRabbit();
  admin = await server.admin.createChannel();
}, 90_000);
afterAll(() => server?.stop());

const ctx = (over: object = {}, conn: object = {}) => ({ stepKey: "run_1:send", stepStarts: 1, connections: { rabbitmq: { ...server.conn, ...conn } }, ...over });
let n = 0;
const queue = async (args = {}) => (await admin.assertQueue(`q${++n}`, { arguments: args })).queue;
const count = async (q: string) => (await admin.checkQueue(q)).messageCount;
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(PASSWORD);
  return e as Error & { code: string };
}

describe("rabbitmq/publish@1", () => {
  test("to a queue: persistent JSON with the step's key as its id", async () => {
    const q = await queue();
    expect(await publish({ queue: q, message: { n: 1 }, headers: { tenant: "a" }, priority: 3 }, ctx())).toEqual({ status: "sent", messageId: "run_1:send" });
    const m = await admin.get(q, { noAck: true });
    if (!m) throw new Error("no message");
    expect(m.content.toString()).toBe('{"n":1}');
    expect(m.properties).toMatchObject({ messageId: "run_1:send", contentType: "application/json", deliveryMode: 2, headers: { tenant: "a" }, priority: 3 });
  });

  test("to an exchange by routing key; text and bytes keep their type", async () => {
    const q = await queue();
    await admin.assertExchange("orders", "topic");
    await admin.bindQueue(q, "orders", "paid.*");
    await publish({ exchange: "orders", routingKey: "paid.br", message: "olá" }, ctx());
    await publish({ exchange: "orders", routingKey: "paid.br", contentBase64: "AAEC" }, ctx());
    const [a, b] = [await admin.get(q, { noAck: true }), await admin.get(q, { noAck: true })] as any[];
    expect([a.content.toString(), a.properties.contentType]).toEqual(["olá", "text/plain"]);
    expect([[...b.content], b.properties.contentType]).toEqual([[0, 1, 2], "application/octet-stream"]);
  });

  test("a later start sends nothing, or the same id again with atLeastOnce", async () => {
    const q = await queue();
    expect(await publish({ queue: q, message: "x" }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_sent", messageId: "run_1:send" });
    expect(await count(q)).toBe(0);
    expect(await publish({ queue: q, message: "x", atLeastOnce: true }, ctx({ stepStarts: 2 }))).toEqual({ status: "sent", messageId: "run_1:send" });
    expect(await count(q)).toBe(1);
  });

  test("refusals: no queue, no exchange, nobody bound, a full queue", async () => {
    const fail = (input: object) => failure(publish({ message: "x", ...input }, ctx()), publishContract);
    expect((await fail({ queue: "nope" })).code).toBe("not_found");
    expect(await fail({ exchange: "nope" })).toMatchObject({ code: "not_found", message: expect.stringContaining("no exchange 'nope'") as any });
    await admin.assertExchange("lonely", "direct");
    expect((await fail({ exchange: "lonely", routingKey: "a" })).code).toBe("not_found");
    const full = await queue({ "x-max-length": 1, "x-overflow": "reject-publish" });
    await publish({ queue: full, message: "x" }, ctx());
    expect((await fail({ queue: full })).code).toBe("provider_rejected");
  });

  test("the connection: a wrong password, a virtual host it may not use, nothing listening, no URL", async () => {
    const q = await queue();
    const fail = async (url: string) => (await failure(publish({ queue: q, message: "x" }, ctx({}, { url })), publishContract)).code;
    expect(await fail(server.conn.url.replace(PASSWORD, "wrong-one"))).toBe("unauthorized");
    expect(await fail(`${server.conn.url}/nope`)).toBe("forbidden");
    expect(await fail("amqp://127.0.0.1:9")).toBe("rabbitmq_not_sent");
    expect(publishContract.nothingDone).toEqual(["rabbitmq_not_sent"]);
    const e: any = await publish({ queue: q, message: "x" }, ctx({}, { url: "http://a:secret-pw@b" })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(e.message).not.toContain("secret-pw");
  });

  test("many at once share one connection; one that fails does not touch the others", async () => {
    const q = await queue();
    const all = await Promise.allSettled(Array.from({ length: 50 }, (_, i) => publish({ queue: i % 10 ? q : "nope", message: i }, ctx())));
    expect(all.filter((r) => r.status === "fulfilled")).toHaveLength(45);
    expect(await count(q)).toBe(45);
  });

  test("a connection the broker closes: the next call opens another", async () => {
    const q = await queue();
    await publish({ queue: q, message: "x" }, ctx());
    server.exec("rabbitmqctl", "close_all_connections", "test");
    const again = await amqp.connect(server.conn.url);
    again.on("error", () => {});
    admin = await again.createChannel();
    await Bun.sleep(200);
    expect((await publish({ queue: q, message: "x" }, ctx())).status).toBe("sent");
  }, 20_000);
});

describe("rabbitmq/get-messages@1", () => {
  test("looks without taking; remove takes", async () => {
    const q = await queue();
    for (const i of [1, 2, 3]) await publish({ queue: q, message: { i } }, ctx());
    const look = await getMessages({ queue: q, limit: 2, format: "json" }, ctx());
    expect(look).toMatchObject({ messages: [{ value: { i: 1 }, messageId: "run_1:send", routingKey: q, redelivered: false }, { value: { i: 2 } }], left: 1 });
    // The broker puts them back just after it answered that the channel is closed.
    for (let i = 0; i < 50 && (await count(q)) < 3; i++) await Bun.sleep(20);
    expect(await count(q)).toBe(3);
    const taken = await getMessages({ queue: q, limit: 2, remove: true }, ctx());
    expect(taken.messages.map((m) => [m.value, m.redelivered])).toEqual([['{"i":1}', true], ['{"i":2}', true]]);
    expect(await count(q)).toBe(1);
  });

  test("an empty queue, text that is not JSON, a missing queue", async () => {
    const q = await queue();
    expect(await getMessages({ queue: q }, ctx())).toEqual({ messages: [], left: 0 });
    await publish({ queue: q, message: "not json" }, ctx());
    expect((await getMessages({ queue: q, format: "json" }, ctx())).messages[0]!.value).toBe("not json");
    expect((await getMessages({ queue: q, format: "base64" }, ctx())).messages[0]!.value).toBe("bm90IGpzb24=");
    expect((await failure(getMessages({ queue: "nope" }, ctx()), getContract)).code).toBe("not_found");
    expect((await failure(getMessages({ queue: q }, ctx({}, { url: "amqp://127.0.0.1:9" })), getContract)).code).toBe("upstream_unavailable");
  });
});

describe("rabbitmq/listen@1", () => {
  // A host's ctx.deliver: keeps what it stored; `lose` fails that call, as a crash before the store.
  const host = (lose = 0, listenMs = 400) => {
    const got: { id: string; value: any }[] = [];
    let calls = 0;
    const deliver = async (messages: any[]) => {
      if (messages.length && ++calls === lose) throw Object.assign(new Error("gone"), { code: "source_lost" });
      return got.push(...messages);
    };
    return { got, ctx: { ...ctx(), deliver, listenMs } };
  };

  test("stores in order, then acknowledges: the queue is empty after it", async () => {
    const q = await queue();
    for (let i = 0; i < 250; i++) admin.sendToQueue(q, Buffer.from(JSON.stringify({ i })), { messageId: `m${i}`, headers: { tenant: "a" } });
    await Bun.sleep(100);
    const { got, ctx } = host();
    expect(await listen({ queue: q, format: "json" }, ctx)).toEqual({});
    expect(got.map((m) => m.value.value.i)).toEqual(Array.from({ length: 250 }, (_, i) => i));
    expect(got[0]).toMatchObject({ id: "m0", value: { messageId: "m0", routingKey: q, headers: { tenant: "a" }, redelivered: false } });
    expect(await count(q)).toBe(0);
  });

  test("a message sent while it listens arrives at once", async () => {
    const q = await queue();
    const { got, ctx } = host();
    const done = listen({ queue: q }, ctx);
    await Bun.sleep(150);
    admin.sendToQueue(q, Buffer.from("late"));
    await done;
    expect(got.map((m) => m.value.value)).toEqual(["late"]);
    expect(got[0]!.id).toHaveLength(36); // no messageId: one of its own
  });

  test("what was not stored stays in the queue, with the same ids", async () => {
    const q = await queue();
    for (let i = 0; i < 150; i++) admin.sendToQueue(q, Buffer.from(String(i)), { messageId: `m${i}` });
    await Bun.sleep(100);
    const first = host(2);
    const e: any = await listen({ queue: q }, first.ctx).catch((e) => e);
    expect(e.code).toBe("source_lost");
    const second = host();
    await listen({ queue: q }, second.ctx);
    expect([...first.got, ...second.got].map((m) => m.id)).toEqual(Array.from({ length: 150 }, (_, i) => `m${i}`));
  });

  test("no queue, a queue deleted while it listens, nothing listening", async () => {
    const run = (q: string, conn = {}) => failure(listen({ queue: q }, { ...host(0, 5_000).ctx, ...ctx({}, conn) } as any), listenContract);
    expect((await run("nope")).code).toBe("not_found");
    const q = await queue();
    const gone = run(q);
    await Bun.sleep(150);
    await admin.deleteQueue(q);
    expect((await gone).code).toBe("not_found");
    expect((await run("x", { url: "amqp://a:b@127.0.0.1:9" })).code).toBe("upstream_unavailable");
  });
});
