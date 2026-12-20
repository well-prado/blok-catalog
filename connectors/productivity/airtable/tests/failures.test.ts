// The failures every airtable node shares, against the fake: wrong token, 429, 5xx, a dropped connection, nothing listening.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_BASE, FAKE_TABLE, FAKE_TOKEN, startFakeAirtable } from "../fake/server";
import createContract from "../nodes/v1/airtable/create-records/create-records.contract.json";
import create from "../nodes/v1/airtable/create-records/create-records";
import listContract from "../nodes/v1/airtable/list-records/list-records.contract.json";
import list from "../nodes/v1/airtable/list-records/list-records";
import updateContract from "../nodes/v1/airtable/update-records/update-records.contract.json";
import update from "../nodes/v1/airtable/update-records/update-records";
import { failure } from "./contract";

const fake = startFakeAirtable();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ airtable: { token: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (connections: unknown = conn()) => ({ stepKey: "run_1:s", attempt: 1, stepStarts: 1, connections });
const at = { baseId: FAKE_BASE, table: FAKE_TABLE };
const records = [{ fields: { Email: "ada@example.com" } }];
const nodes = [
  { name: "list-records", contract: listContract, run: (c: any) => list(at, c) },
  { name: "create-records", contract: createContract, run: (c: any) => create({ ...at, records }, c) },
  { name: "update-records", contract: updateContract, run: (c: any) => update({ ...at, records, fieldsToMergeOn: ["Email"] }, c) },
];

for (const n of nodes)
  describe(n.name, () => {
    test("a wrong token: unauthorized, and the message does not carry it", async () => {
      const e = await failure(n.run(ctx(conn({ token: "pat-wrong-token" }))), n.contract, FAKE_TOKEN);
      expect(e).toMatchObject({ code: "unauthorized", message: "Authentication required" });
      expect(e.message).not.toContain("wrong-token");
    });

    test("429: rate_limited, with Airtable's documented 30 s wait", async () => {
      fake.limit();
      const e = await failure(n.run(ctx()), n.contract, FAKE_TOKEN);
      expect(e.code).toBe("rate_limited");
      expect(e.message).toBe("Rate limit exceeded. Please try again later (retry after 30 s)");
    });

    test("a 5xx: upstream_unavailable", async () => {
      fake.script({ path: "/v0/*/*", status: 503 });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
    });

    test("a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: "/v0/*/*", drop: true, times: 2 });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
    });

    test("nothing listening: upstream_unavailable", async () => {
      expect((await failure(n.run(ctx(conn({ apiBase: "http://127.0.0.1:1" }))), n.contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
    });

    test("no token in the connection: a configuration error, nothing sent", async () => {
      const e: any = await n.run(ctx({ airtable: { apiBase: fake.url } })).catch((e: unknown) => e);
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
      fake.script({ path: "/v0/*/*", status, body: { error: { type: "X", message: `said ${status}` } }, times: 2 });
      const e = await failure(n.run(ctx()), n.contract, FAKE_TOKEN);
      expect([status, e.code]).toEqual([status, code]);
    }
  });
