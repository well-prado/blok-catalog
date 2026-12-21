// launchdarkly/evaluate@1 against the fake SDK polling endpoint: each evaluation step the contract promises, the
// unsupported ones answering the default, and every error.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { SDK_KEY, startFakeLaunchdarkly } from "../fake/server";
import contract from "../nodes/v1/launchdarkly/evaluate/evaluate.contract.json";
import evaluateNode from "../nodes/v1/launchdarkly/evaluate/evaluate";
import { forgetFlags } from "../nodes/v1/launchdarkly/lib/client";
import { evaluate } from "../nodes/v1/launchdarkly/lib/evaluate";

const fake = startFakeLaunchdarkly();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  forgetFlags();
});

const conn = (over: Record<string, unknown> = {}) => ({ launchdarkly: { sdkKey: SDK_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:flag", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const run = (flag: string, context: any, extra: Record<string, unknown> = {}) => evaluateNode({ flag, context, ...extra }, ctx());

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(SDK_KEY);
  return e as Error & { code: string };
}

function fitsContract(out: any) {
  const props = contract.output.properties;
  for (const k of Object.keys(out)) expect(Object.keys(props)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
  for (const k of Object.keys(out.reason)) expect(Object.keys(props.reason.properties)).toContain(k);
}

describe("launchdarkly/evaluate@1", () => {
  test("GET /sdk/latest-all with the SDK key as Authorization (no Bearer); the fallthrough variation", async () => {
    const out = await run("new-checkout", { key: "u1", country: "US" });
    expect(out).toEqual({ flag: "new-checkout", value: false, variationIndex: 0, reason: { kind: "FALLTHROUGH" } });
    fitsContract(out);
    expect(fake.requests[0]).toMatchObject({ method: "GET", path: "/sdk/latest-all" });
    expect(fake.requests[0]!.headers.get("authorization")).toBe(SDK_KEY);
  });

  test("the flags are kept 30 s: one fetch for many evaluations", async () => {
    for (const key of ["a", "b", "c"]) await run("new-checkout", { key });
    expect(fake.requests).toHaveLength(1);
  });

  test("off: the offVariation; off with none: the default", async () => {
    expect(await run("kill-switch", { key: "u1" })).toMatchObject({ value: false, variationIndex: 1, reason: { kind: "OFF" } });
    expect(await run("no-off-variation", { key: "u1" }, { default: "dflt" })).toEqual({ flag: "no-off-variation", value: "dflt", reason: { kind: "OFF" } });
  });

  test("individual targets: a user key (from targets, through contextTargets) and another kind's key", async () => {
    expect(await run("new-checkout", { key: "vip-2" })).toMatchObject({ value: true, reason: { kind: "TARGET_MATCH" } });
    expect(await run("new-checkout", { kind: "organization", key: "org-acme" })).toMatchObject({ value: true, reason: { kind: "TARGET_MATCH" } });
    expect(await run("new-checkout", { kind: "organization", key: "vip-2" })).toMatchObject({ reason: { kind: "FALLTHROUGH" } });
  });

  test("an 'in' rule: RULE_MATCH with its index and id", async () => {
    const out = await run("new-checkout", { key: "u1", country: "BR" });
    expect(out).toEqual({ flag: "new-checkout", value: true, variationIndex: 1, reason: { kind: "RULE_MATCH", ruleIndex: 0, ruleId: "rule-br" } });
    fitsContract(out);
  });

  test("clauses: all must match; negate inverts; a missing attribute never matches; an array attribute matches any element", async () => {
    expect(await run("new-checkout", { key: "u1", email: "ana@example.com", plan: "beta" })).toMatchObject({ reason: { kind: "RULE_MATCH", ruleId: "rule-not-staff" } });
    expect(await run("new-checkout", { key: "u1", email: "staff@example.com", plan: "beta" })).toMatchObject({ reason: { kind: "FALLTHROUGH" } });
    expect(await run("new-checkout", { key: "u1", plan: "beta" })).toMatchObject({ reason: { kind: "FALLTHROUGH" } });
    expect(await run("new-checkout", { key: "u1", country: ["US", "PT"] })).toMatchObject({ reason: { kind: "RULE_MATCH", ruleId: "rule-br" } });
  });

  test("a clause about another context kind does not match", async () => {
    expect(await run("new-checkout", { kind: "device", key: "d1", country: "BR" })).toMatchObject({ reason: { kind: "FALLTHROUGH" } });
  });

  test("prerequisites: met serves the flag; unmet serves its off variation with PREREQUISITE_FAILED", async () => {
    expect(await run("needs-checkout", { key: "vip-1" })).toMatchObject({ value: "new", reason: { kind: "FALLTHROUGH" } });
    expect(await run("needs-checkout", { key: "u1" })).toEqual({ flag: "needs-checkout", value: "old", variationIndex: 1, reason: { kind: "PREREQUISITE_FAILED", prerequisiteKey: "new-checkout" } });
  });

  test("a prerequisite cycle: the default, MALFORMED_FLAG", () => {
    const flags = {
      a: { key: "a", on: true, prerequisites: [{ key: "b", variation: 0 }], variations: [1, 2], fallthrough: { variation: 0 } },
      b: { key: "b", on: true, prerequisites: [{ key: "a", variation: 0 }], variations: [1, 2], fallthrough: { variation: 0 } },
    };
    expect(evaluate(flags, "a", { key: "u" }, "d")).toMatchObject({ value: "d", reason: { kind: "ERROR", errorKind: "MALFORMED_FLAG" } });
  });

  test("an unknown or deleted flag: the default, FLAG_NOT_FOUND", async () => {
    expect(await run("nope", { key: "u1" }, { default: 42 })).toEqual({ flag: "nope", value: 42, reason: { kind: "ERROR", errorKind: "FLAG_NOT_FOUND" } });
    expect(await run("gone", { key: "u1" })).toMatchObject({ value: null, reason: { errorKind: "FLAG_NOT_FOUND" } });
  });

  test("a variation index the flag does not have: the default, MALFORMED_FLAG", async () => {
    expect(await run("broken", { key: "u1" }, { default: "safe" })).toMatchObject({ value: "safe", reason: { kind: "ERROR", errorKind: "MALFORMED_FLAG" } });
  });

  test("not evaluated here: a percentage rollout, another operator, a multi-kind context answer the default, UNSUPPORTED", async () => {
    for (const [flag, context] of [["rollout", { key: "u1" }], ["regex-rule", { key: "u1", email: "a@acme.com" }], ["new-checkout", { kind: "multi", key: "x" }]] as const) {
      const out = await run(flag, context, { default: "fallback" });
      expect(out).toMatchObject({ value: "fallback", reason: { kind: "ERROR", errorKind: "UNSUPPORTED" } });
      expect(out.reason.detail).toBeString();
      fitsContract(out);
    }
  });

  test("a target that matched first still decides, before an unsupported rule", () => {
    const flags = { f: { key: "f", on: true, targets: [{ values: ["u1"], variation: 1 }], rules: [{ clauses: [{ attribute: "x", op: "matches", values: ["."] }], variation: 0 }], fallthrough: { variation: 0 }, variations: ["a", "b"] } };
    expect(evaluate(flags, "f", { key: "u1" }, null)).toMatchObject({ value: "b", reason: { kind: "TARGET_MATCH" } });
  });

  test("a blank flag or a context without key: invalid_input, nothing sent", async () => {
    expect((await failure(run(" ", { key: "u1" }))).code).toBe("invalid_input");
    expect((await failure(run("x", { name: "no key" }))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors", () => {
  test("read only: rate_limited, upstream_unavailable and timeout are retryable", () => {
    expect(contract.effects).toEqual([]);
    expect(contract.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
  });
  test("no sdkKey: unauthorized, nothing sent", async () => {
    expect((await failure(evaluateNode({ flag: "x", context: { key: "u" } }, ctx({ connections: conn({ sdkKey: undefined }) })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });
  test("a wrong SDK key (401): unauthorized, without the key", async () => {
    const e = await failure(evaluateNode({ flag: "x", context: { key: "u" } }, ctx({ connections: conn({ sdkKey: "sdk-wrong-123" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("sdk-wrong-123");
  });
  test("429: rate_limited; a 5xx or a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/sdk/latest-all", status: 429 });
    expect((await failure(run("x", { key: "u" }))).code).toBe("rate_limited");
    fake.script({ path: "/sdk/latest-all", status: 503 });
    expect((await failure(run("x", { key: "u" }))).code).toBe("upstream_unavailable");
    fake.script({ path: "/sdk/latest-all", drop: true, times: 2 });
    expect((await failure(run("x", { key: "u" }))).code).toBe("upstream_unavailable");
  });
  test("no answer in time: timeout", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    }) as any;
    try {
      expect((await failure(run("x", { key: "u" }))).code).toBe("timeout");
    } finally {
      globalThis.fetch = real;
    }
  });
});
