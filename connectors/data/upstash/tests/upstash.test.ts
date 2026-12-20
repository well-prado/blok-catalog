// The upstash nodes against the fake Upstash Redis REST API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeUpstash } from "../fake/server";
import getContract from "../nodes/v1/upstash/get/get.contract.json";
import setContract from "../nodes/v1/upstash/set/set.contract.json";
import incrContract from "../nodes/v1/upstash/incr/incr.contract.json";
import get from "../nodes/v1/upstash/get/get";
import set from "../nodes/v1/upstash/set/set";
import incr from "../nodes/v1/upstash/incr/incr";

const fake = startFakeUpstash();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.store.clear();
});

const conn = (over: Record<string, unknown> = {}) => ({ upstash: { url: fake.url, token: FAKE_TOKEN, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:kv", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(contract: { errors: string[] }, p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  return e as Error & { code: string };
}

function fitsContract(contract: any, out: any) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("every contract implements its kv family interface; rate_limited/upstream_unavailable retryable; incr's timeout is not", () => {
  expect(getContract.implements).toBe("kv/get@1");
  expect(setContract.implements).toBe("kv/set@1");
  expect(incrContract.implements).toBe("kv/incr@1");
  for (const c of [getContract, setContract, incrContract]) {
    expect(c.retryable).toContain("rate_limited");
    expect(c.retryable).toContain("upstream_unavailable");
    for (const r of c.retryable) expect(c.errors).toContain(r);
  }
  expect(incrContract.retryable).not.toContain("timeout");
});

describe("upstash/set@1 and upstash/get@1", () => {
  test("SET sends the command as a JSON array with the bearer token; GET reads it back", async () => {
    const out = await set({ key: "greeting", value: "hi" }, ctx());
    expect(out).toEqual({ ok: true, status: "set", found: true, value: "hi" });
    fitsContract(setContract, out);
    expect(fake.requests[0]).toMatchObject({ method: "POST", path: "/", body: ["SET", "greeting", "hi"] });
    expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);

    const read = await get({ key: "greeting" }, ctx());
    expect(read).toEqual({ found: true, value: "hi" });
    fitsContract(getContract, read);
    expect(fake.requests[1]!.body).toEqual(["GET", "greeting"]);
  });

  test("ttlSeconds is SET ... EX", async () => {
    await set({ key: "session", value: "s1", ttlSeconds: 60 }, ctx());
    expect(fake.requests[0]!.body).toEqual(["SET", "session", "s1", "EX", 60]);
    expect(fake.store.get("session")).toEqual({ value: "s1", ttl: 60 });
  });

  test("a missing key: found false, no value", async () => {
    const out = await get({ key: "nope" }, ctx());
    expect(out).toEqual({ found: false });
    fitsContract(getContract, out);
  });

  test("a url with a trailing slash still posts to /", async () => {
    await get({ key: "k" }, ctx({ connections: conn({ url: fake.url + "/" }) }));
    expect(fake.requests[0]!.path).toBe("/");
  });

  test("an empty key is invalid_input, nothing sent", async () => {
    expect((await failure(getContract, get({ key: "" }, ctx()))).code).toBe("invalid_input");
    expect((await failure(setContract, set({ key: "", value: "x" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("upstash/incr@1", () => {
  test("INCR and the expiry run in one EVAL; the expiry is set on the first increment only", async () => {
    const one = await incr({ key: "hits", ttlSeconds: 60 }, ctx());
    expect(one).toEqual({ found: true, value: 1 });
    fitsContract(incrContract, one);
    const body = fake.requests[0]!.body;
    expect(body[0]).toBe("EVAL");
    expect(body.slice(2)).toEqual([1, "hits", 60, 1]);
    fake.store.get("hits")!.ttl = 42; // time passed
    expect(await incr({ key: "hits", ttlSeconds: 60 }, ctx())).toEqual({ found: true, value: 2 });
    expect(fake.store.get("hits")).toEqual({ value: "2", ttl: 42 });
  });

  test("without ttlSeconds the key gets no expiry", async () => {
    await incr({ key: "total" }, ctx());
    expect(fake.requests[0]!.body.slice(2)).toEqual([1, "total", 0, 1]);
    expect(fake.store.get("total")).toEqual({ value: "1", ttl: -1 });
  });

  test("by adds that much (INCRBY); a negative by subtracts", async () => {
    expect(await incr({ key: "stock", by: 5 }, ctx())).toEqual({ found: true, value: 5 });
    expect(fake.requests[0]!.body[1]).toContain("INCRBY");
    expect(fake.requests[0]!.body.slice(2)).toEqual([1, "stock", 0, 5]);
    expect(await incr({ key: "stock", by: -2 }, ctx())).toEqual({ found: true, value: 3 });
  });

  test("a key holding text: invalid_input, in Redis's words", async () => {
    await set({ key: "name", value: "ana" }, ctx());
    const e = await failure(incrContract, incr({ key: "name" }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("not an integer");
  });

  test("an empty key is invalid_input, nothing sent", async () => {
    expect((await failure(incrContract, incr({ key: "" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors, for every node", () => {
  const calls = [
    ["get", getContract, (c: any) => get({ key: "k" }, c)],
    ["set", setContract, (c: any) => set({ key: "k", value: "v" }, c)],
    ["incr", incrContract, (c: any) => incr({ key: "k" }, c)],
  ] as const;

  for (const [name, contract, call] of calls) {
    describe(name, () => {
      test("no token: unauthorized, nothing sent", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ token: undefined }) })))).code).toBe("unauthorized");
        expect(fake.requests).toHaveLength(0);
      });
      test("no url: unauthorized (the connection is incomplete)", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ url: undefined }) })))).code).toBe("unauthorized");
      });
      test("a wrong token (401): unauthorized, and the message does not carry it", async () => {
        const e = await failure(contract, call(ctx({ connections: conn({ token: "wrong-token-123" }) })));
        expect(e).toMatchObject({ code: "unauthorized", message: "Unauthorized" });
        expect(e.message).not.toContain("wrong-token-123");
      });
      test("the plan's request limit: quota_exceeded", async () => {
        fake.script({ path: "/", status: 400, body: { error: "ERR max daily request limit exceeded. Limit: 10000, Usage: 10000." } });
        expect((await failure(contract, call(ctx()))).code).toBe("quota_exceeded");
      });
      test("403: forbidden", async () => {
        fake.script({ path: "/", status: 403, body: { error: "NOPERM this user has no permissions to run this command" } });
        expect((await failure(contract, call(ctx()))).code).toBe("forbidden");
      });
      test("429: rate_limited", async () => {
        fake.script({ path: "/", status: 429, body: { error: "ERR max concurrent connections exceeded" } });
        expect((await failure(contract, call(ctx()))).code).toBe("rate_limited");
      });
      test("a 5xx: upstream_unavailable", async () => {
        fake.script({ path: "/", status: 502 });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
      });
      test("a dropped connection: upstream_unavailable", async () => {
        fake.script({ path: "/", drop: true, times: 2 });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
      });
      test("nothing listening: upstream_unavailable", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ url: "http://127.0.0.1:1" }) })))).code).toBe("upstream_unavailable");
      });
      test("no answer in time: timeout", async () => {
        const real = globalThis.fetch;
        globalThis.fetch = (async () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        }) as any;
        try {
          expect((await failure(contract, call(ctx()))).code).toBe("timeout");
        } finally {
          globalThis.fetch = real;
        }
      });
    });
  }
});
