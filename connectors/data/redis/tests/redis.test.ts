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
    expect(out).toEqual({ value: "hello" });
    fitsContract(out, getContract);
    expect(await get({ key: fresh() }, ctx())).toEqual({ value: null });
  });

  test("a key that holds a list: redis_refused, in Redis's words", async () => {
    const k = fresh();
    await client.send("LPUSH", [k, "a"]);
    const e = await failure(get({ key: k }, ctx()), getContract);
    expect(e.code).toBe("redis_refused");
    expect(e.message).toContain("WRONGTYPE");
  });

  test("a wrong password: redis_refused, and the message does not carry it", async () => {
    const wrong = { redis: { url: redis.url.replace(PASSWORD, "secret-pw") } };
    const e = await failure(get({ key: "a" }, ctx({ connections: wrong })), getContract);
    expect(e.code).toBe("redis_refused");
    expect(e.message).toContain("WRONGPASS");
  });

  test("nothing listening: redis_unreachable at once, and the message does not carry the url", async () => {
    const down = { redis: { url: "redis://:secret-pw@127.0.0.1:1" } };
    const started = Date.now();
    const e = await failure(get({ key: "a" }, ctx({ connections: down })), getContract);
    expect(e.code).toBe("redis_unreachable");
    expect(e.message).not.toContain("127.0.0.1:1");
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  test("a dropped connection: the next call connects again", async () => {
    const k = fresh();
    await client.set(k, "v");
    expect(await get({ key: k }, ctx())).toEqual({ value: "v" });
    await client.send("CLIENT", ["KILL", "TYPE", "normal", "SKIPME", "yes"]);
    await Bun.sleep(50);
    expect(await get({ key: k }, ctx())).toEqual({ value: "v" });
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
    expect(out).toEqual({ status: "set" });
    fitsContract(out, setContract);
    expect(await client.get(k)).toBe("v1");
    const ttl = await client.ttl(k);
    expect(ttl).toBeGreaterThan(90);
    expect(ttl).toBeLessThanOrEqual(100);
  });

  test("without ttlSeconds the key never expires; a plain set overwrites", async () => {
    const k = fresh();
    await client.set(k, "old", "EX", 50);
    expect(await set({ key: k, value: "new" }, ctx())).toEqual({ status: "set" });
    expect(await client.get(k)).toBe("new");
    expect(await client.ttl(k)).toBe(-1);
  });

  test("onlyIfAbsent: sets an absent key, and leaves a present one as it was", async () => {
    const k = fresh();
    expect(await set({ key: k, value: "first", onlyIfAbsent: true }, ctx())).toEqual({ status: "set" });
    expect(await set({ key: k, value: "second", onlyIfAbsent: true }, ctx())).toEqual({ status: "not_set" });
    expect(await client.get(k)).toBe("first");
  });

  test("onlyIfAbsent on a step that started before: sets nothing and answers maybe_set", async () => {
    const k = fresh();
    const out = await set({ key: k, value: "v", onlyIfAbsent: true }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ status: "maybe_set" });
    fitsContract(out, setContract);
    expect(await client.get(k)).toBeNull();
  });

  test("a plain set on a step that started before sets again: repeating it changes nothing", async () => {
    const k = fresh();
    expect(await set({ key: k, value: "v" }, ctx({ stepStarts: 2 }))).toEqual({ status: "set" });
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

  test("a step that started before adds nothing and answers maybe_incremented", async () => {
    const k = fresh();
    await client.set(k, "5");
    const out = await incr({ key: k }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ status: "maybe_incremented" });
    fitsContract(out, incrContract);
    expect(await client.get(k)).toBe("5");
  });

  test("a key that is not an integer: redis_refused", async () => {
    const k = fresh();
    await client.set(k, "abc");
    const e = await failure(incr({ key: k, ttlSeconds: 10 }, ctx()), incrContract);
    expect(e.code).toBe("redis_refused");
    expect(e.message).toContain("not an integer");
  });
});
