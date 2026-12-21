// growthbook/evaluate@1 against the fake SDK endpoint, and its evaluator against vectors from GrowthBook's own SDK test
// suite (github.com/growthbook/growthbook, packages/sdk-js/test/cases.json, MIT): the numbers below are that file's.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { CLIENT_KEY, DECRYPTION_KEY, ENCRYPTED_KEY, encrypt, startFakeGrowthbook } from "../fake/server";
import contract from "../nodes/v1/growthbook/evaluate/evaluate.contract.json";
import evaluateNode from "../nodes/v1/growthbook/evaluate/evaluate";
import { bucketRanges, evalCondition, evaluate, hash } from "../nodes/v1/growthbook/lib/evaluate";
import { decrypt, forgetFeatures } from "../nodes/v1/growthbook/lib/client";

const fake = startFakeGrowthbook();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  forgetFeatures();
});

const conn = (over: Record<string, unknown> = {}) => ({ growthbook: { clientKey: CLIENT_KEY, apiHost: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:flag", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(DECRYPTION_KEY);
  return e as Error & { code: string };
}

function fitsContract(out: any) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("GrowthBook's SDK vectors", () => {
  test("hash, versions 1 and 2", () => {
    const cases: [string, string, number, number | null][] = [
      ["", "a", 1, 0.22],
      ["", "b", 1, 0.077],
      ["b", "a", 1, 0.946],
      ["ef", "d", 1, 0.652],
      ["asdf", "8952klfjas09ujk", 1, 0.549],
      ["", "123", 1, 0.011],
      ["", '___)((*":&', 1, 0.563],
      ["seed", "a", 2, 0.0505],
      ["seed", "b", 2, 0.2696],
      ["foo", "ab", 2, 0.2575],
      ["foo", "def", 2, 0.2019],
      ["89123klj", "8952klfjas09ujkasdf", 2, 0.124],
      ["", "a", 99, null],
    ];
    for (const [seed, value, version, want] of cases) expect(hash(seed, value, version)).toBe(want);
  });

  test("bucket ranges: coverage shrinks each range from its start; bad weights fall back to equal", () => {
    expect(bucketRanges(2, 1)).toEqual([[0, 0.5], [0.5, 1]]);
    expect(bucketRanges(2, 0.5)).toEqual([[0, 0.25], [0.5, 0.75]]);
    expect(bucketRanges(2, 0)).toEqual([[0, 0], [0.5, 0.5]]);
    expect(bucketRanges(2, 1, [0.4, 0.1])).toEqual([[0, 0.5], [0.5, 1]]);
  });

  // [name, attributes, features, key, {value, on, source, ruleId}]
  const features: [string, any, any, string, any][] = [
    ["unknown feature key", {}, {}, "my-feature", { value: null, on: false, source: "unknownFeature" }],
    ["defaults when empty", {}, { feature: {} }, "feature", { value: null, on: false, source: "defaultValue" }],
    ["force rule with rule id", {}, { feature: { defaultValue: 2, rules: [{ id: "a", force: 1 }] } }, "feature", { value: 1, on: true, source: "force", ruleId: "a" }],
    ["force rules - force false", {}, { feature: { defaultValue: true, rules: [{ force: false }] } }, "feature", { value: false, on: false, source: "force" }],
    ["force rules - coverage included", { id: "3" }, { feature: { defaultValue: 2, rules: [{ force: 1, coverage: 0.5 }] } }, "feature", { value: 1, on: true, source: "force" }],
    ["force rules - coverage excluded", { id: "1" }, { feature: { defaultValue: 2, rules: [{ id: "a", force: 1, coverage: 0.5 }] } }, "feature", { value: 2, on: true, source: "defaultValue" }],
    ["force rules - coverage missing hashAttribute", {}, { feature: { defaultValue: 2, rules: [{ force: 1, coverage: 0.5 }] } }, "feature", { value: 2, on: true, source: "defaultValue" }],
    ["force rules - coverage equal to hash excluded", { id: "a" }, { feature: { defaultValue: 0, rules: [{ id: "r", force: 1, coverage: 0.0505, hashVersion: 2, seed: "seed" }] } }, "feature", { value: 0, on: false, source: "defaultValue" }],
    ["force rules - coverage just above hash included", { id: "a" }, { feature: { defaultValue: 0, rules: [{ id: "r", force: 1, coverage: 0.0506, hashVersion: 2, seed: "seed" }] } }, "feature", { value: 1, on: true, source: "force", ruleId: "r" }],
    ["force rules - condition pass", { country: "US", browser: "firefox" }, { feature: { defaultValue: 2, rules: [{ force: 1, condition: { country: { $in: ["US", "CA"] }, browser: "firefox" } }] } }, "feature", { value: 1, on: true, source: "force" }],
    ["force rules - condition fail", { country: "US", browser: "chrome" }, { feature: { defaultValue: 2, rules: [{ force: 1, condition: { country: { $in: ["US", "CA"] }, browser: "firefox" } }] } }, "feature", { value: 2, on: true, source: "defaultValue" }],
    ["force rules - coverage with bad hash version", { id: "1" }, { feature: { defaultValue: 2, rules: [{ force: 1, coverage: 1.0, hashVersion: 99 }] } }, "feature", { value: 2, on: true, source: "defaultValue" }],
    ["force rules - hashVersion 2 excludes user that v1 would include", { id: "user3" }, { feature: { defaultValue: 0, rules: [{ force: 1, coverage: 0.5, hashVersion: 2 }] } }, "feature", { value: 0, on: false, source: "defaultValue" }],
    ["empty experiment rule - c", { id: "123" }, { feature: { rules: [{ variations: ["a", "b", "c"] }] } }, "feature", { value: "c", on: true, source: "experiment" }],
    ["empty experiment rule - b", { id: "fds" }, { feature: { rules: [{ variations: ["a", "b", "c"] }] } }, "feature", { value: "b", on: true, source: "experiment" }],
    ["skips experiment on coverage", { id: "123" }, { feature: { defaultValue: 0, rules: [{ variations: [0, 1, 2, 3], coverage: 0.01 }, { force: 3 }] } }, "feature", { value: 3, on: true, source: "force" }],
    ["handles integer hashAttribute", { id: 123 }, { feature: { defaultValue: 0, rules: [{ variations: [0, 1] }] } }, "feature", { value: 1, on: true, source: "experiment" }],
    ["skip experiment on missing hashAttribute", { id: "123" }, { feature: { defaultValue: 0, rules: [{ variations: [0, 1, 2, 3], hashAttribute: "company" }, { force: 3 }] } }, "feature", { value: 3, on: true, source: "force" }],
    ["Force rule with range, ignores coverage", { id: "1" }, { feature: { defaultValue: 0, rules: [{ force: 2, coverage: 0.01, range: [0, 0.99] }] } }, "feature", { value: 2, on: true, source: "force" }],
    ["Force rule, skip due to range", { id: "1" }, { feature: { defaultValue: 0, rules: [{ force: 2, range: [0, 0.01] }] } }, "feature", { value: 0, on: false, source: "defaultValue" }],
    ["Support passthrough variations", { id: "1" }, { feature: { defaultValue: 0, rules: [{ key: "holdout", variations: [1, 2], hashVersion: 2, ranges: [[0, 0.01], [0.01, 1.0]], meta: [{}, { passthrough: true }] }, { key: "experiment", variations: [3, 4], hashVersion: 2, ranges: [[0, 0.5], [0.5, 1.0]] }] } }, "feature", { value: 3, on: true, source: "experiment" }],
    ["a value of \"off\" is still on", {}, { feature: { defaultValue: "on", rules: [{ force: "off" }] } }, "feature", { value: "off", on: true, source: "force" }],
    ["an empty array value is on", {}, { feature: { defaultValue: null, rules: [{ force: [] }] } }, "feature", { value: [], on: true, source: "force" }],
  ];
  for (const [name, attributes, feats, key, want] of features)
    test(`feature: ${name}`, () => {
      const got = evaluate(feats, key, attributes, undefined);
      expect({ value: got.value, on: got.on, source: got.source, ...(got.ruleId ? { ruleId: got.ruleId } : {}) }).toEqual(want);
    });

  test("conditions: the supported operators, and a missing attribute as null", () => {
    expect(evalCondition({ name: "world" }, { $not: { name: "hello" } })).toBe(true);
    expect(evalCondition({ age: 5 }, { age: { $gt: 3, $lte: 5 } })).toBe(true);
    expect(evalCondition({ tags: ["a", "b"] }, { tags: { $in: ["b"] } })).toBe(true);
    expect(evalCondition({}, { x: { $eq: null } })).toBe(true);
    expect(evalCondition({}, { $nor: [] })).toBe(false);
    expect(evalCondition({ id: "1" }, { constructor: { $exists: false } })).toBe(true);
    expect(evalCondition({ a: { b: 2 } }, { "a.b": 2 })).toBe(true);
  });

  test("decrypt: GrowthBook's own encrypted payload; a wrong key is unauthorized", () => {
    const payload = "m5ylFM6ndyOJA2OPadubkw==.Uu7ViqgKEt/dWvCyhI46q088PkAEJbnXKf3KPZjf9IEQQ+A8fojNoxw4wIbPX3aj";
    expect(decrypt(payload, "Zvwv/+uhpFDznZ6SX28Yjg==")).toEqual({ feature: { defaultValue: true } });
    expect(() => decrypt(payload, "Zvwv/+uhpFDznZ6SX39Yjg==")).toThrow();
  });
});

describe("unsupported rules answer the caller's default, never a guess", () => {
  test("an unknown operator, a prerequisite, a namespace, a saved group", () => {
    const cases = [
      { rules: [{ id: "re", condition: { email: { $regex: "@acme" } }, force: true }] },
      { rules: [{ id: "pre", parentConditions: [{ id: "x", condition: { value: true } }], force: true }] },
      { rules: [{ id: "ns", variations: [0, 1], namespace: ["pricing", 0, 0.5] }] },
      { rules: [{ id: "grp", condition: { id: { $inGroup: "beta" } }, force: true }] },
    ];
    for (const f of cases) expect(evaluate({ f }, "f", { id: "1", email: "a@acme.com" }, "fallback")).toMatchObject({ value: "fallback", source: "unsupported", ruleId: f.rules[0]!.id });
  });

  test("a rule that already decided comes first: a later unsupported rule is never reached", () => {
    const f = { defaultValue: 0, rules: [{ force: 1 }, { condition: { x: { $regex: "." } }, force: 2 }] };
    expect(evaluate({ f }, "f", {}, 9)).toMatchObject({ value: 1, source: "force" });
  });
});

describe("growthbook/evaluate@1", () => {
  test("fetches GET /api/features/{clientKey}; a condition decides", async () => {
    const out = await evaluateNode({ feature: "dark-mode", attributes: { id: "u1", country: "BR" } }, ctx());
    expect(out).toEqual({ feature: "dark-mode", value: true, on: true, source: "force", ruleId: "fr_br" });
    fitsContract(out);
    expect(fake.requests[0]).toMatchObject({ method: "GET", path: `/api/features/${CLIENT_KEY}` });
    expect(await evaluateNode({ feature: "dark-mode", attributes: { country: "US" } }, ctx())).toMatchObject({ value: false, source: "defaultValue" });
  });

  test("the features are kept 60 s: one fetch for many evaluations", async () => {
    for (const id of ["a", "b", "c"]) await evaluateNode({ feature: "new-checkout", attributes: { id } }, ctx());
    expect(fake.requests).toHaveLength(1);
  });

  test("a 50% rollout splits users by their id, stably", async () => {
    let on = 0;
    for (let i = 0; i < 400; i++) {
      const out = await evaluateNode({ feature: "new-checkout", attributes: { id: `user-${i}` } }, ctx());
      const again = evaluate(fake.state.features, "new-checkout", { id: `user-${i}` }, undefined);
      expect(again.value).toBe(out.value);
      if (out.on) on++;
    }
    expect(on).toBeGreaterThan(160);
    expect(on).toBeLessThan(240);
  });

  test("an experiment answers its key and variation", async () => {
    const out = await evaluateNode({ feature: "button-color", attributes: { id: "user-7" } }, ctx());
    expect(out).toMatchObject({ source: "experiment", experimentKey: "button-test", inExperiment: true, ruleId: "exp_1" });
    expect(["blue", "green"][out.variationId!]).toBe(out.value as string);
    fitsContract(out);
  });

  test("an unknown feature: the default, source unknownFeature", async () => {
    expect(await evaluateNode({ feature: "nope", default: "x" }, ctx())).toEqual({ feature: "nope", value: "x", on: true, source: "unknownFeature" });
  });

  test("a prerequisite rule: the default, source unsupported", async () => {
    expect(await evaluateNode({ feature: "gated", default: "safe" }, ctx())).toMatchObject({ value: "safe", source: "unsupported", ruleId: "pre" });
  });

  test("encrypted features are decrypted with decryptionKey", async () => {
    const out = await evaluateNode({ feature: "dark-mode", attributes: { country: "PT" } }, ctx({ connections: conn({ clientKey: ENCRYPTED_KEY, decryptionKey: DECRYPTION_KEY }) }));
    expect(out.value).toBe(true);
  });

  test("encrypted features with no or a wrong decryptionKey: unauthorized", async () => {
    expect((await failure(evaluateNode({ feature: "dark-mode" }, ctx({ connections: conn({ clientKey: ENCRYPTED_KEY }) })))).code).toBe("unauthorized");
    const wrong = Buffer.alloc(16, 9).toString("base64");
    const e = await failure(evaluateNode({ feature: "dark-mode" }, ctx({ connections: conn({ clientKey: ENCRYPTED_KEY, decryptionKey: wrong }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain(wrong);
    expect(encrypt({ a: 1 })).toContain(".");
  });

  test("an unknown clientKey (400): unauthorized", async () => {
    const e = await failure(evaluateNode({ feature: "x" }, ctx({ connections: conn({ clientKey: "sdk-nope" }) })));
    expect(e).toMatchObject({ code: "unauthorized", message: "GrowthBook does not know this clientKey: Invalid API key" });
  });

  test("a blank feature or attributes that are not an object: invalid_input, nothing sent", async () => {
    expect((await failure(evaluateNode({ feature: "  " }, ctx()))).code).toBe("invalid_input");
    expect((await failure(evaluateNode({ feature: "x", attributes: [] as any }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("no clientKey, or one that is not a key: unauthorized, nothing sent", async () => {
    expect((await failure(evaluateNode({ feature: "x" }, ctx({ connections: conn({ clientKey: undefined }) })))).code).toBe("unauthorized");
    expect((await failure(evaluateNode({ feature: "x" }, ctx({ connections: conn({ clientKey: "../x" }) })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("read only: rate_limited, upstream_unavailable and timeout are retryable", () => {
    expect(contract.effects).toEqual([]);
    expect(contract.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
  });

  test("429: rate_limited; a 5xx or a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/api/features/*", status: 429, body: { status: 429, error: "Too many requests" } });
    expect((await failure(evaluateNode({ feature: "x" }, ctx()))).code).toBe("rate_limited");
    fake.script({ path: "/api/features/*", status: 502 });
    expect((await failure(evaluateNode({ feature: "x" }, ctx()))).code).toBe("upstream_unavailable");
    fake.script({ path: "/api/features/*", drop: true, times: 2 });
    expect((await failure(evaluateNode({ feature: "x" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("no answer in time: timeout", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    }) as any;
    try {
      expect((await failure(evaluateNode({ feature: "x" }, ctx()))).code).toBe("timeout");
    } finally {
      globalThis.fetch = real;
    }
  });
});
