// The redis nodes against a real redis:7 in Docker (fake/server.ts): one test per behaviour the contracts promise.
// One container serves the whole file; each test works on keys of its own.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { RedisClient } from "bun";
import { PASSWORD, startRedis } from "../fake/server";
import getContract from "../nodes/v1/redis/get/get.contract.json";
import setContract from "../nodes/v1/redis/set/set.contract.json";
import incrContract from "../nodes/v1/redis/incr/incr.contract.json";
import get from "../nodes/v1/redis/get/get";
import set from "../nodes/v1/redis/set/set";
import incr from "../nodes/v1/redis/incr/incr";
import remove from "../nodes/v1/redis/delete/delete";
import removeContract from "../nodes/v1/redis/delete/delete.contract.json";
import push from "../nodes/v1/redis/push/push";
import pushContract from "../nodes/v1/redis/push/push.contract.json";
import listRange from "../nodes/v1/redis/list-range/list-range";
import listRangeContract from "../nodes/v1/redis/list-range/list-range.contract.json";
import publish from "../nodes/v1/redis/publish/publish";
import publishContract from "../nodes/v1/redis/publish/publish.contract.json";
import listKeys from "../nodes/v1/redis/list-keys/list-keys";
import listKeysContract from "../nodes/v1/redis/list-keys/list-keys.contract.json";

let redis: Awaited<ReturnType<typeof startRedis>>;
let client: RedisClient;
beforeAll(async () => {
  redis = await startRedis();
  client = redis.client;
}, 60_000);
afterAll(() => redis?.stop());

let n = 0;
const fresh = () => `k${++n}`;

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:count",
  attempt: 1,
  stepStarts: 1,
  connections: { redis: { url: redis.url } },
  ...over,
});

// The thrown error, checked for a declared code and for never carrying the URL or its password.
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(PASSWORD);
  expect(String(e.message)).not.toContain("secret-pw");
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("redis/get@1", () => {
  test("answers the value, and null for a missing key", async () => {
    const k = fresh();
    await client.set(k, "hello");
    const out = await get({ key: k }, ctx());
    expect(out).toEqual({ found: true, value: "hello" });
    fitsContract(out, getContract);
    expect(await get({ key: fresh() }, ctx())).toEqual({ found: false, value: null });
  });

  test("a key that holds a list: conflict, in Redis's words", async () => {
    const k = fresh();
    await client.send("LPUSH", [k, "a"]);
    const e = await failure(get({ key: k }, ctx()), getContract);
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("WRONGTYPE");
  });

  test("a wrong password: unauthorized, and the message does not carry it", async () => {
    const wrong = { redis: { url: redis.url.replace(PASSWORD, "secret-pw") } };
    const e = await failure(get({ key: "a" }, ctx({ connections: wrong })), getContract);
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("WRONGPASS");
  });

  test("nothing listening: upstream_unavailable at once, and the message does not carry the url", async () => {
    const down = { redis: { url: "redis://:secret-pw@127.0.0.1:1" } };
    const started = Date.now();
    const e = await failure(get({ key: "a" }, ctx({ connections: down })), getContract);
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).not.toContain("127.0.0.1:1");
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  test("a dropped connection: the next call connects again", async () => {
    const k = fresh();
    await client.set(k, "v");
    expect(await get({ key: k }, ctx())).toEqual({ found: true, value: "v" });
    await client.send("CLIENT", ["KILL", "TYPE", "normal", "SKIPME", "yes"]);
    await Bun.sleep(50);
    expect(await get({ key: k }, ctx())).toEqual({ found: true, value: "v" });
  });

  test("a connection without url: a configuration error, not a business one", async () => {
    const e: any = await get({ key: "a" }, ctx({ connections: { redis: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined(); // an unexpected 500
  });

  test("a url that is no Redis URL: a configuration error that does not echo it", async () => {
    const e: any = await get({ key: "a" }, ctx({ connections: { redis: { url: "postgres://:secret-pw@db" } } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(e.message).not.toContain("secret-pw");
  });
});

describe("redis/set@1", () => {
  test("sets the value, with an expiry", async () => {
    const k = fresh();
    const out = await set({ key: k, value: "v1", ttlSeconds: 100 }, ctx());
    expect(out).toEqual({ status: "set", ok: true });
    fitsContract(out, setContract);
    expect(await client.get(k)).toBe("v1");
    const ttl = await client.ttl(k);
    expect(ttl).toBeGreaterThan(90);
    expect(ttl).toBeLessThanOrEqual(100);
  });

  test("without ttlSeconds the key never expires; a plain set overwrites", async () => {
    const k = fresh();
    await client.set(k, "old", "EX", 50);
    expect(await set({ key: k, value: "new" }, ctx())).toEqual({ status: "set", ok: true });
    expect(await client.get(k)).toBe("new");
    expect(await client.ttl(k)).toBe(-1);
  });

  test("onlyIfAbsent: sets an absent key, and leaves a present one as it was", async () => {
    const k = fresh();
    expect(await set({ key: k, value: "first", onlyIfAbsent: true }, ctx())).toEqual({ status: "set", ok: true });
    expect(await set({ key: k, value: "second", onlyIfAbsent: true }, ctx())).toEqual({ status: "not_set", ok: false });
    expect(await client.get(k)).toBe("first");
  });

  test("onlyIfAbsent on a step that started before: sets nothing and answers maybe_set", async () => {
    const k = fresh();
    const out = await set({ key: k, value: "v", onlyIfAbsent: true }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ status: "maybe_set", ok: false });
    fitsContract(out, setContract);
    expect(await client.get(k)).toBeNull();
  });

  test("a plain set on a step that started before sets again: repeating it changes nothing", async () => {
    const k = fresh();
    expect(await set({ key: k, value: "v" }, ctx({ stepStarts: 2 }))).toEqual({ status: "set", ok: true });
    expect(await client.get(k)).toBe("v");
  });
});

describe("redis/incr@1", () => {
  test("a missing key starts at 0: answers 1, then 2", async () => {
    const k = fresh();
    const out = await incr({ key: k }, ctx());
    expect(out).toEqual({ status: "incremented", value: 1 });
    fitsContract(out, incrContract);
    expect(await incr({ key: k }, ctx())).toEqual({ status: "incremented", value: 2 });
    expect(await client.ttl(k)).toBe(-1);
  });

  test("ttlSeconds expires the key from its creation; later increments keep that expiry", async () => {
    const k = fresh();
    await incr({ key: k, ttlSeconds: 100 }, ctx());
    expect(await client.ttl(k)).toBeGreaterThan(90);
    await client.expire(k, 30);
    expect(await incr({ key: k, ttlSeconds: 100 }, ctx())).toEqual({ status: "incremented", value: 2 });
    expect(await client.ttl(k)).toBeLessThanOrEqual(30);
  });

  test("a step that started before adds nothing and answers maybe_incremented with the value now", async () => {
    const k = fresh();
    await client.set(k, "5");
    const out = await incr({ key: k }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ status: "maybe_incremented", value: 5 });
    fitsContract(out, incrContract);
    expect(await client.get(k)).toBe("5");
  });

  test("by adds that much (negative subtracts)", async () => {
    const k = fresh();
    expect(await incr({ key: k, by: 5 }, ctx())).toEqual({ status: "incremented", value: 5 });
    expect(await incr({ key: k, by: -2 }, ctx())).toEqual({ status: "incremented", value: 3 });
  });

  test("a step that started before on a missing key answers maybe_incremented with 0", async () => {
    expect(await incr({ key: fresh() }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_incremented", value: 0 });
  });

  test("a key that is not an integer: conflict", async () => {
    const k = fresh();
    await client.set(k, "abc");
    const e = await failure(incr({ key: k, ttlSeconds: 10 }, ctx()), incrContract);
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("not an integer");
  });
});

describe("redis/delete@1", () => {
  test("deletes the keys and counts the ones that were there", async () => {
    const [a, b] = [fresh(), fresh()];
    await client.set(a, "1");
    const out = await remove({ keys: [a, b] }, ctx());
    expect(out).toEqual({ deleted: 1 });
    fitsContract(out, removeContract);
    expect(await client.get(a)).toBeNull();
    expect(await remove({ keys: [a, b] }, ctx({ stepStarts: 2 }))).toEqual({ deleted: 0 });
  });
});

describe("redis/push@1 and redis/list-range@1", () => {
  test("pushes at the end, in order; reads all or a part", async () => {
    const k = fresh();
    const out = await push({ key: k, values: ["a", "b"] }, ctx());
    expect(out).toEqual({ status: "pushed", length: 2 });
    fitsContract(out, pushContract);
    await push({ key: k, values: ["c"] }, ctx());
    const all = await listRange({ key: k }, ctx());
    expect(all).toEqual({ values: ["a", "b", "c"], length: 3 });
    fitsContract(all, listRangeContract);
    expect(await listRange({ key: k, from: -2, to: -1 }, ctx())).toEqual({ values: ["b", "c"], length: 3 });
    expect(await listRange({ key: fresh() }, ctx())).toEqual({ values: [], length: 0 });
  });

  test("start and keep: the newest first, the oldest dropped", async () => {
    const k = fresh();
    for (const v of ["a", "b", "c", "d"]) await push({ key: k, values: [v], start: true, keep: 3 }, ctx());
    expect((await listRange({ key: k }, ctx())).values).toEqual(["d", "c", "b"]);
    await push({ key: k, values: ["z"], keep: 2 }, ctx());
    expect((await listRange({ key: k }, ctx())).values).toEqual(["b", "z"]);
  });

  test("a step that started before pushes nothing; a key of another type: conflict", async () => {
    const k = fresh();
    await push({ key: k, values: ["a"] }, ctx());
    expect(await push({ key: k, values: ["a"] }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_pushed", length: 1 });
    const text = fresh();
    await client.set(text, "v");
    expect((await failure(push({ key: text, values: ["a"] }, ctx()), pushContract)).code).toBe("conflict");
    expect((await failure(listRange({ key: text }, ctx()), listRangeContract)).code).toBe("conflict");
  });
});

describe("redis/publish@1", () => {
  test("a subscriber gets it; nobody listening is 0; a step that started before publishes nothing", async () => {
    const channel = fresh();
    expect(await publish({ channel, message: "x" }, ctx())).toEqual({ status: "published", receivers: 0 });
    const got: string[] = [];
    const listener = await client.duplicate();
    await listener.subscribe(channel, (message) => void got.push(message));
    const out = await publish({ channel, message: "hello" }, ctx());
    expect(out).toEqual({ status: "published", receivers: 1 });
    fitsContract(out, publishContract);
    expect(await publish({ channel, message: "again" }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_published" });
    await Bun.sleep(50);
    expect(got).toEqual(["hello"]);
    listener.close();
  });
});

describe("redis/list-keys@1", () => {
  test("the keys that match, no more than limit", async () => {
    const p = fresh();
    for (let i = 0; i < 30; i++) await client.set(`${p}:${i}`, "v");
    const out = await listKeys({ pattern: `${p}:*` }, ctx());
    expect(out.keys).toHaveLength(30);
    expect(out.truncated).toBe(false);
    fitsContract(out, listKeysContract);
    const some = await listKeys({ pattern: `${p}:*`, limit: 5 }, ctx());
    expect(some.keys).toHaveLength(5);
    expect(some.truncated).toBe(true);
  });
});
