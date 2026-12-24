// The pipedrive nodes against the fake Pipedrive API: one test per behaviour their contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_ADD_TIME, FAKE_TOKEN, startFakePipedrive } from "../fake/server";
import personContract from "../nodes/v1/pipedrive/upsert-person/upsert-person.contract.json";
import upsertPerson from "../nodes/v1/pipedrive/upsert-person/upsert-person";
import dealContract from "../nodes/v1/pipedrive/create-deal/create-deal.contract.json";
import createDeal from "../nodes/v1/pipedrive/create-deal/create-deal";

const fake = startFakePipedrive();
const CUSTOM = "dcf558aac1ae4e8c4f849ba5e668430d8df9be12"; // a custom field's key
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.clear();
});

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:crm",
  attempt: 1,
  stepStarts: 1,
  connections: { pipedrive: { apiToken: FAKE_TOKEN, apiBase: fake.url } },
  ...over,
});

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  expect(String(e.message)).not.toContain("api_token");
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("pipedrive/upsert-person@1", () => {
  test("no person with that e-mail: searches exactly, then creates one", async () => {
    const out = await upsertPerson({ email: "Ana@Example.com", name: "Ana", phone: "+5511999990000", orgId: 7, fields: { [CUSTOM]: "lead", job_title: "CTO" } }, ctx());
    expect(out).toEqual({ status: "created", personId: 1, name: "Ana" });
    fitsContract(out, personContract);
    expect(fake.requests).toHaveLength(2);
    const [search, create] = fake.requests;
    expect(search).toMatchObject({ method: "GET", path: "/api/v2/persons/search" });
    expect(Object.fromEntries(search!.query)).toEqual({ term: "ana@example.com", fields: "email", exact_match: "true", limit: "1" });
    expect(create).toMatchObject({ method: "POST", path: "/api/v2/persons" });
    expect(create!.body).toEqual({
      name: "Ana",
      job_title: "CTO",
      custom_fields: { [CUSTOM]: "lead" },
      phones: [{ value: "+5511999990000", primary: true }],
      org_id: 7,
      emails: [{ value: "ana@example.com", primary: true, label: "work" }],
    });
  });

  test("a person with that e-mail is updated, not duplicated", async () => {
    fake.seed({ name: "Ana", emails: ["ana@example.com"], phones: [], org_id: null, owner_id: null });
    const out = await upsertPerson({ email: "ana@example.com", name: "Ana Souza", ownerId: 3 }, ctx());
    expect(out).toEqual({ status: "updated", personId: 1, name: "Ana Souza" });
    expect(fake.requests[1]).toMatchObject({ method: "PATCH", path: "/api/v2/persons/1", body: { name: "Ana Souza", owner_id: 3 } });
    expect(fake.persons).toHaveLength(1);
  });

  test("found and nothing to change: existing, no write", async () => {
    fake.seed({ name: "Ana", emails: ["ana@example.com"], phones: [], org_id: null, owner_id: null });
    expect(await upsertPerson({ email: "ana@example.com" }, ctx())).toEqual({ status: "existing", personId: 1, name: "Ana" });
    expect(fake.requests).toHaveLength(1);
  });

  test("a retried step finds the person its first start created", async () => {
    await upsertPerson({ email: "ana@example.com", name: "Ana" }, ctx());
    const again = await upsertPerson({ email: "ana@example.com", name: "Ana" }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(again).toMatchObject({ status: "updated", personId: 1 });
    expect(fake.persons).toHaveLength(1);
  });

  test("a new person without a name is named by the e-mail", async () => {
    expect(await upsertPerson({ email: "bia@example.com" }, ctx())).toMatchObject({ status: "created", name: "bia@example.com" });
  });

  test("companyDomain builds https://<domain>.pipedrive.com and refuses anything else", async () => {
    const e: any = await upsertPerson({ email: "a@b.co" }, ctx({ connections: { pipedrive: { apiToken: FAKE_TOKEN, companyDomain: "evil.com/x?" } } })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });

  test("no apiToken: a configuration error, nothing sent", async () => {
    const e: any = await upsertPerson({ email: "a@b.co" }, ctx({ connections: { pipedrive: { apiBase: fake.url } } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("not an e-mail: invalid_input, nothing sent", async () => {
      expect((await failure(upsertPerson({ email: "nope" }, ctx()), personContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("a wrong token: unauthorized, and the message carries neither token", async () => {
      const e = await failure(upsertPerson({ email: "a@b.co" }, ctx({ connections: { pipedrive: { apiToken: "wrong-token-123", apiBase: fake.url } } })), personContract);
      expect(e.code).toBe("unauthorized");
      expect(e.message).not.toContain("wrong-token-123");
    });
    test("403: forbidden", async () => {
      fake.script({ path: "/api/v2/persons/search", status: 403, body: { success: false, error: "You do not have permissions", errorCode: 403 } });
      expect((await failure(upsertPerson({ email: "a@b.co" }, ctx()), personContract)).code).toBe("forbidden");
    });
    test("402: quota_exceeded", async () => {
      fake.script({ path: "/api/v2/persons/search", status: 402, body: { success: false, error: "Payment required", errorCode: 402 } });
      expect((await failure(upsertPerson({ email: "a@b.co" }, ctx()), personContract)).code).toBe("quota_exceeded");
    });
    test("a create Pipedrive refuses: invalid_input, in Pipedrive's words", async () => {
      fake.script({ method: "POST", path: "/api/v2/persons", status: 400, body: { success: false, error: "Owner not found", errorCode: 400 } });
      const e = await failure(upsertPerson({ email: "a@b.co", ownerId: 99 }, ctx()), personContract);
      expect(e.code).toBe("invalid_input");
      expect(e.message).toContain("Owner not found");
    });
    test("a 410 (an unexpected 4xx): provider_rejected", async () => {
      fake.script({ path: "/api/v2/persons/search", status: 410, body: { success: false, error: "Gone", errorCode: 410 } });
      expect((await failure(upsertPerson({ email: "a@b.co" }, ctx()), personContract)).code).toBe("provider_rejected");
    });
    test("429: rate_limited, with Retry-After", async () => {
      fake.script({ path: "/api/v2/persons/search", status: 429, body: { success: false, error: "Request over limit", errorCode: 429 } });
      const e = await failure(upsertPerson({ email: "a@b.co" }, ctx()), personContract);
      expect(e.code).toBe("rate_limited");
      expect(e.message).toContain("retry after");
    });
    test("a 5xx: upstream_unavailable", async () => {
      fake.script({ path: "/api/v2/persons/search", status: 503 });
      expect((await failure(upsertPerson({ email: "a@b.co" }, ctx()), personContract)).code).toBe("upstream_unavailable");
    });
    test("a dropped connection: upstream_unavailable", async () => {
      fake.script({ method: "POST", path: "/api/v2/persons", drop: true });
      expect((await failure(upsertPerson({ email: "a@b.co" }, ctx()), personContract)).code).toBe("upstream_unavailable");
    });
    test("nothing listening: upstream_unavailable", async () => {
      const down = { pipedrive: { apiToken: FAKE_TOKEN, apiBase: "http://127.0.0.1:1" } };
      expect((await failure(upsertPerson({ email: "a@b.co" }, ctx({ connections: down })), personContract)).code).toBe("upstream_unavailable");
    });
  });
});

describe("pipedrive/create-deal@1", () => {
  test("creates the deal once, with Pipedrive's field names, and answers its id", async () => {
    fake.seed({ name: "Ana", emails: ["ana@example.com"], phones: [], org_id: null, owner_id: null });
    const out = await createDeal({ title: "Website", value: 5000, currency: "BRL", personId: 1, stageId: 2, ownerId: 9, expectedCloseDate: "2027-01-31", fields: { [CUSTOM]: "x" } }, ctx());
    expect(out).toEqual({ status: "created", title: "Website", dealId: 102, pipelineId: 1, stageId: 2, addTime: FAKE_ADD_TIME });
    fitsContract(out, dealContract);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]).toMatchObject({ method: "POST", path: "/api/v2/deals" });
    expect(fake.requests[0]!.headers.get("x-api-token")).toBe(FAKE_TOKEN);
    expect(fake.requests[0]!.body).toEqual({ custom_fields: { [CUSTOM]: "x" }, title: "Website", value: 5000, currency: "BRL", person_id: 1, stage_id: 2, owner_id: 9, expected_close_date: "2027-01-31" });
  });

  test("a step that started before creates nothing and answers maybe_created", async () => {
    const out = await createDeal({ title: "Website" }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ status: "maybe_created", title: "Website" });
    fitsContract(out, dealContract);
    expect(fake.requests).toHaveLength(0);
  });

  test("outside a run (stepStarts null) it creates", async () => {
    expect(await createDeal({ title: "Website" }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "created" });
  });

  describe("errors", () => {
    test("bad currency and bad date: invalid_input, nothing sent", async () => {
      expect((await failure(createDeal({ title: "W", currency: "real" }, ctx()), dealContract)).code).toBe("invalid_input");
      expect((await failure(createDeal({ title: "W", expectedCloseDate: "31/01/2027" }, ctx()), dealContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("an unknown person: invalid_input, in Pipedrive's words", async () => {
      const e = await failure(createDeal({ title: "W", personId: 404 }, ctx()), dealContract);
      expect(e).toMatchObject({ code: "invalid_input" });
      expect(e.message).toContain("Person not found");
    });
    test("a wrong token: unauthorized", async () => {
      expect((await failure(createDeal({ title: "W" }, ctx({ connections: { pipedrive: { apiToken: "nope-123", apiBase: fake.url } } })), dealContract)).code).toBe("unauthorized");
    });
    test("403: forbidden", async () => {
      fake.script({ path: "/api/v2/deals", status: 403, body: { success: false, error: "Forbidden", errorCode: 403 } });
      expect((await failure(createDeal({ title: "W" }, ctx()), dealContract)).code).toBe("forbidden");
    });
    test("402: quota_exceeded", async () => {
      fake.script({ path: "/api/v2/deals", status: 402, body: { success: false, error: "Payment required", errorCode: 402 } });
      expect((await failure(createDeal({ title: "W" }, ctx()), dealContract)).code).toBe("quota_exceeded");
    });
    test("an unexpected 4xx: provider_rejected", async () => {
      fake.script({ path: "/api/v2/deals", status: 410, body: { success: false, error: "Gone", errorCode: 410 } });
      expect((await failure(createDeal({ title: "W" }, ctx()), dealContract)).code).toBe("provider_rejected");
    });
    test("429: rate_limited, with Retry-After", async () => {
      fake.script({ path: "/api/v2/deals", status: 429, body: { success: false, error: "Rate limit", errorCode: 429 } });
      expect((await failure(createDeal({ title: "W" }, ctx()), dealContract)).code).toBe("rate_limited");
    });
    test("a 5xx or a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: "/api/v2/deals", status: 500 });
      expect((await failure(createDeal({ title: "W" }, ctx()), dealContract)).code).toBe("upstream_unavailable");
      fake.script({ path: "/api/v2/deals", drop: true });
      expect((await failure(createDeal({ title: "W" }, ctx()), dealContract)).code).toBe("upstream_unavailable");
    });
  });
});

test("no answer in time: timeout (both nodes)", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (() => Promise.reject(new DOMException("The operation timed out.", "TimeoutError"))) as unknown as typeof fetch;
  try {
    expect((await failure(upsertPerson({ email: "a@b.co" }, ctx()), personContract)).code).toBe("timeout");
    expect((await failure(createDeal({ title: "W" }, ctx()), dealContract)).code).toBe("timeout");
  } finally {
    globalThis.fetch = real;
  }
});
