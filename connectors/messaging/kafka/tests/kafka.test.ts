// The kafka nodes against a real Kafka 4.1 broker in Docker (fake/server.ts): one test per promised behaviour.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Producer, stringSerializers } from "@platformatic/kafka";
import { PASSWORD, startKafka } from "../fake/server";
import produceContract from "../nodes/v1/kafka/produce/produce.contract.json";
import readContract from "../nodes/v1/kafka/read/read.contract.json";
import produce from "../nodes/v1/kafka/produce/produce";
import read from "../nodes/v1/kafka/read/read";

let server: Awaited<ReturnType<typeof startKafka>>;
beforeAll(async () => void (server = await startKafka()), 90_000);
afterAll(() => server?.stop());

const ctx = (over: object = {}, conn: object = {}) => ({ stepKey: "run_1:send", stepStarts: 1, connections: { kafka: { ...server.conn, ...conn } }, ...over });
let n = 0;
async function topic(partitions = 1) {
  const name = `t${++n}`;
  await server.admin.createTopics({ topics: [name], partitions, replicas: 1 });
  return name;
}
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(PASSWORD);
  return e as Error & { code: string };
}

describe("kafka/produce@1", () => {
  test("writes text, JSON and a tombstone, each with the step's id", async () => {
    const t = await topic();
    const out = await produce({ topic: t, records: [{ key: "a", value: "olá" }, { key: "b", value: { n: 1 }, headers: { tenant: "x" } }, { key: "a", value: null }] }, ctx());
    expect(out).toEqual({ status: "sent", count: 3, offsets: [{ partition: 0, offset: "0" }] });
    const { records } = await read({ topic: t, format: "json" }, ctx());
    expect(records.map((r) => [r.key, r.value])).toEqual([["a", "olá"], ["b", { n: 1 }], ["a", null]]);
    expect(records[1]!.headers).toEqual([{ name: "blok-message-id", value: "run_1:send#1" }, { name: "tenant", value: "x" }]);
  });

  test("a key keeps its partition; a partition can be named", async () => {
    const t = await topic(3);
    await produce({ topic: t, records: Array.from({ length: 9 }, (_, i) => ({ key: `k${i % 3}`, value: String(i) })) }, ctx());
    const { records } = await read({ topic: t }, ctx());
    for (const k of ["k0", "k1", "k2"]) expect(new Set(records.filter((r) => r.key === k).map((r) => r.partition)).size).toBe(1);
    expect((await produce({ topic: t, records: [{ value: "x", partition: 2 }] }, ctx())).offsets[0]!.partition).toBe(2);
    expect((await failure(produce({ topic: t, records: [{ value: "x", partition: 3 }] }, ctx()), produceContract)).code).toBe("not_found");
  });

  test("a later start writes nothing, or the same ids again with atLeastOnce", async () => {
    const t = await topic();
    expect(await produce({ topic: t, records: [{ value: "x" }] }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_sent", count: 0, offsets: [] });
    await produce({ topic: t, records: [{ value: "x" }], atLeastOnce: true }, ctx({ stepStarts: 2 }));
    expect((await read({ topic: t }, ctx())).records).toHaveLength(1);
  });

  test("many at once: every record written once", async () => {
    const t = await topic(2);
    await Promise.all(Array.from({ length: 40 }, (_, i) => produce({ topic: t, records: [{ key: `k${i}`, value: String(i) }] }, ctx())));
    const { records } = await read({ topic: t, maxRecords: 1000 }, ctx());
    expect(records.map((r) => Number(r.value)).sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i));
  });

  test("refusals: no topic, a record too large, a wrong password, nothing listening", async () => {
    const t = await topic();
    const code = async (input: object, conn = {}) => (await failure(produce({ topic: t, records: [{ value: "x" }], ...input }, ctx({}, conn)), produceContract)).code;
    expect(await code({ topic: "nope" })).toBe("not_found");
    expect(await code({ records: [{ value: "x".repeat(2_000_000) }] })).toBe("invalid_input");
    expect(await code({}, { password: "wrong-one" })).toBe("unauthorized");
    expect(await code({}, { brokers: "127.0.0.1:9" })).toBe("kafka_not_sent");
    expect(produceContract.nothingDone).toEqual(["kafka_not_sent"]);
    expect((await produce({ topic: t, records: [{ value: "x" }] }, ctx())).status).toBe("sent"); // the client still works
  }, 20_000);
});

describe("kafka/read@1", () => {
  test("goes on from next, record by record, and says when it is at the end", async () => {
    const t = await topic();
    await produce({ topic: t, records: ["a", "b", "c"].map((value) => ({ value })) }, ctx());
    const first = await read({ topic: t, maxRecords: 2 }, ctx());
    expect(first).toMatchObject({ records: [{ value: "a", offset: "0" }, { value: "b" }], next: [{ partition: 0, offset: "2" }], atEnd: false });
    const second = await read({ topic: t, offsets: first.next }, ctx());
    expect(second).toMatchObject({ records: [{ value: "c", offset: "2" }], next: [{ partition: 0, offset: "3" }], atEnd: true });
    expect(await read({ topic: t, offsets: first.next }, ctx())).toEqual(second); // a replay reads the same
    expect(await read({ topic: t, offsets: second.next, maxWaitMs: 0 }, ctx())).toEqual({ records: [], next: second.next, atEnd: true });
  });

  test("waits for a new record up to maxWaitMs; from latest skips the old ones", async () => {
    const t = await topic();
    await produce({ topic: t, records: [{ value: "old" }] }, ctx());
    const { next } = await read({ topic: t, from: "latest", maxWaitMs: 0 }, ctx());
    expect(next).toEqual([{ partition: 0, offset: "1" }]);
    const waiting = read({ topic: t, offsets: next, maxWaitMs: 4000 }, ctx());
    await Bun.sleep(300);
    await produce({ topic: t, records: [{ value: "new" }] }, ctx());
    const started = Date.now();
    expect((await waiting).records.map((r) => r.value)).toEqual(["new"]);
    expect(Date.now() - started).toBeLessThan(1500);
  });

  test("an aborted transaction's records are left out, and next goes past them", async () => {
    const t = await topic();
    const p = new Producer({ ...server.options, retries: 3, serializers: stringSerializers, idempotent: true, transactionalId: "tx1" });
    for (const [value, how] of [["kept", "commit"], ["dropped", "abort"]] as const) {
      const tx = await p.beginTransaction();
      await tx.send({ messages: [{ topic: t, value }] });
      await tx[how]();
    }
    await p.close();
    await produce({ topic: t, records: [{ value: "after" }] }, ctx());
    const out = await read({ topic: t }, ctx());
    expect(out.records.map((r) => r.value)).toEqual(["kept", "after"]);
    expect(out.next).toEqual([{ partition: 0, offset: "5" }]); // 3 records and 2 markers
  }, 20_000);

  test("refusals: an offset the topic does not have, no topic, no partition, nothing listening", async () => {
    const t = await topic();
    const code = async (input: object, conn = {}) => (await failure(read({ topic: t, ...input }, ctx({}, conn)), readContract)).code;
    expect(await code({ offsets: [{ partition: 0, offset: "99" }] })).toBe("conflict");
    expect(await code({ offsets: [{ partition: 7, offset: "0" }] })).toBe("not_found");
    expect(await code({ topic: "nope" })).toBe("not_found");
    expect(await code({}, { brokers: "127.0.0.1:9" })).toBe("upstream_unavailable");
  }, 20_000);
});
