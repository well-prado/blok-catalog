// The failures every hubspot node shares, against the fake: wrong token, 429, 5xx, a dropped connection, nothing listening.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeHubSpot } from "../fake/server";
import dealContract from "../nodes/v1/hubspot/create-deal/create-deal.contract.json";
import deal from "../nodes/v1/hubspot/create-deal/create-deal";
import getContract from "../nodes/v1/hubspot/get-contact/get-contact.contract.json";
import get from "../nodes/v1/hubspot/get-contact/get-contact";
import upsertContract from "../nodes/v1/hubspot/upsert-contact/upsert-contact.contract.json";
import upsert from "../nodes/v1/hubspot/upsert-contact/upsert-contact";
import { failure } from "./contract";

const fake = startFakeHubSpot();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ hubspot: { token: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (connections: unknown = conn()) => ({ stepKey: "run_1:s", attempt: 1, stepStarts: 1, connections });
const nodes = [
  { name: "upsert-contact", contract: upsertContract, path: "/crm/v3/objects/contacts/batch/upsert", run: (c: any) => upsert({ email: "ada@example.com" }, c) },
  { name: "create-deal", contract: dealContract, path: "/crm/v3/objects/deals", run: (c: any) => deal({ properties: { dealname: "x" } }, c) },
  { name: "get-contact", contract: getContract, path: "/crm/v3/objects/contacts/*", run: (c: any) => get({ id: "101" }, c) },
];

for (const n of nodes)
  describe(n.name, () => {
    test("a wrong token: unauthorized, and the message does not carry it", async () => {
      const e = await failure(n.run(ctx(conn({ token: "wrong-hubspot-token" }))), n.contract, FAKE_TOKEN);
      expect(e.code).toBe("unauthorized");
      expect(e.message).toStartWith("Authentication credentials not found");
      expect(e.message).not.toContain("wrong-hubspot-token");
    });

    test("429: rate_limited, naming HubSpot's limit", async () => {
      fake.limit();
      const e = await failure(n.run(ctx()), n.contract, FAKE_TOKEN);
      expect(e).toMatchObject({ code: "rate_limited", message: "You have reached your secondly limit." });
    });

    test("a 5xx: upstream_unavailable", async () => {
      fake.script({ path: n.path, status: 502 });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
    });

    test("a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: n.path, drop: true, times: 2 });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
    });

    test("nothing listening: upstream_unavailable", async () => {
      expect((await failure(n.run(ctx(conn({ apiBase: "http://127.0.0.1:1" }))), n.contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
    });

    test("no token in the connection: a configuration error, nothing sent", async () => {
      const e: any = await n.run(ctx({ hubspot: { apiBase: fake.url } })).catch((e: unknown) => e);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBeUndefined();
      expect(fake.requests).toHaveLength(0);
    });
  });

// Each refused HTTP status answers its common code (STANDARD.md).
const REFUSED = [[400, "invalid_input"], [422, "invalid_input"], [403, "forbidden"], [404, "not_found"], [409, "conflict"], [410, "provider_rejected"]] as const;
for (const n of nodes)
  test(`${n.name}: each refused status answers its common code`, async () => {
    for (const [status, code] of REFUSED) {
      fake.reset();
      fake.script({ path: n.path, status, body: { message: `said ${status}` }, times: 2 });
      const e = await failure(n.run(ctx()), n.contract, FAKE_TOKEN);
      expect([status, e.code]).toEqual([status, code]);
    }
  });
