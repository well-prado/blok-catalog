// posthog/flag@1 against the fake flags endpoint.
import { describe, expect, test } from "bun:test";
import { FAKE_KEY } from "../fake/server";
import contract from "../nodes/v1/posthog/flag/flag.contract.json";
import flag from "../nodes/v1/posthog/flag/flag";
import { ctx as stepCtx, failure, fitsContract, useFake } from "./helpers";

const fake = useFake();
const ctx = (over: Record<string, unknown> = {}) => stepCtx(fake, over);

test("asks /flags?v=2 for that one flag and answers it on", async () => {
  const out = await flag({ key: "new-checkout", distinctId: "u_1" }, ctx());
  expect(out).toEqual({ key: "new-checkout", enabled: true, variant: null, reason: "condition_match" });
  fitsContract(contract, out);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({
    method: "POST",
    path: "/flags",
    body: { api_key: FAKE_KEY, distinct_id: "u_1", flag_keys_to_evaluate: ["new-checkout"] },
  });
  expect(fake.requests[0]!.query.get("v")).toBe("2");
});

test("a multivariate flag: its variant and payload", async () => {
  expect(await flag({ key: "pricing-test", distinctId: "u_1" }, ctx())).toEqual({
    key: "pricing-test",
    enabled: true,
    variant: "b",
    payload: '{"price":9}',
    reason: "condition_match",
  });
});

test("personProperties, groups and groupProperties go to PostHog for evaluation", async () => {
  const out = await flag(
    { key: "beta", distinctId: "u_1", personProperties: { plan: "pro" }, groups: { company: "acme" }, groupProperties: { company: { size: 10 } } },
    ctx(),
  );
  expect(out.enabled).toBe(true);
  expect(fake.requests[0]!.body).toMatchObject({ person_properties: { plan: "pro" }, groups: { company: "acme" }, group_properties: { company: { size: 10 } } });
  expect((await flag({ key: "beta", distinctId: "u_1", personProperties: { plan: "free" } }, ctx())).enabled).toBe(false);
});

test("a flag that is off: enabled false", async () => {
  expect(await flag({ key: "off-flag", distinctId: "u_1" }, ctx())).toEqual({ key: "off-flag", enabled: false, variant: null, reason: "no_condition_match" });
});

test("a flag the project does not have: enabled false, not an error", async () => {
  const out = await flag({ key: "nope", distinctId: "u_1" }, ctx());
  expect(out).toEqual({ key: "nope", enabled: false, variant: null });
  fitsContract(contract, out);
});

test("the older decide-shaped payload (an object) is answered as JSON text", async () => {
  fake.script({ path: "/flags", body: { flags: { x: { key: "x", enabled: true, variant: null, metadata: { payload: { a: 1 } } } } } });
  expect(await flag({ key: "x", distinctId: "u_1" }, ctx())).toEqual({ key: "x", enabled: true, variant: null, payload: '{"a":1}' });
});

describe("errors", () => {
  test("a wrong key: unauthorized", async () => {
    const wrong = { posthog: { apiKey: "phc_wrong", apiBase: fake.url } };
    expect((await failure(contract, flag({ key: "new-checkout", distinctId: "u_1" }, ctx({ connections: wrong })))).code).toBe("unauthorized");
  });

  test("an empty key or distinctId: invalid_input, nothing sent", async () => {
    expect((await failure(contract, flag({ key: "", distinctId: "u_1" }, ctx()))).code).toBe("invalid_input");
    expect((await failure(contract, flag({ key: "x", distinctId: "" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("the flag quota spent: quota_exceeded", async () => {
    fake.script({ path: "/flags", body: { flags: {}, errorsWhileComputingFlags: false, quotaLimited: ["feature_flags"] } });
    expect((await failure(contract, flag({ key: "new-checkout", distinctId: "u_1" }, ctx()))).code).toBe("quota_exceeded");
  });

  test("PostHog could not compute the flag: upstream_unavailable", async () => {
    fake.script({ path: "/flags", body: { flags: {}, errorsWhileComputingFlags: true } });
    expect((await failure(contract, flag({ key: "new-checkout", distinctId: "u_1" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("an error elsewhere does not hide a flag PostHog did compute", async () => {
    fake.script({ path: "/flags", body: { flags: { a: { key: "a", enabled: true, variant: null } }, errorsWhileComputingFlags: true } });
    expect((await flag({ key: "a", distinctId: "u_1" }, ctx())).enabled).toBe(true);
  });

  test("403: forbidden", async () => {
    fake.script({ path: "/flags", status: 403, body: { detail: "forbidden" } });
    expect((await failure(contract, flag({ key: "a", distinctId: "u_1" }, ctx()))).code).toBe("forbidden");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/flags", status: 429 });
    expect((await failure(contract, flag({ key: "a", distinctId: "u_1" }, ctx()))).code).toBe("rate_limited");
  });

  test("a 5xx or a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/flags", status: 502 }, { path: "/flags", drop: true });
    expect((await failure(contract, flag({ key: "a", distinctId: "u_1" }, ctx()))).code).toBe("upstream_unavailable");
    expect((await failure(contract, flag({ key: "a", distinctId: "u_1" }, ctx()))).code).toBe("upstream_unavailable");
  });
});
