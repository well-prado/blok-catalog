// The failures every notion node shares, against the fake: wrong token, 429, 5xx, a dropped connection, nothing listening.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_DB, FAKE_TOKEN, startFakeNotion } from "../fake/server";
import createContract from "../nodes/v1/notion/create-page/create-page.contract.json";
import create from "../nodes/v1/notion/create-page/create-page";
import queryContract from "../nodes/v1/notion/query-database/query-database.contract.json";
import query from "../nodes/v1/notion/query-database/query-database";
import updateContract from "../nodes/v1/notion/update-page/update-page.contract.json";
import update from "../nodes/v1/notion/update-page/update-page";
import { failure } from "./contract";

const fake = startFakeNotion();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ notion: { token: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (connections: unknown = conn()) => ({ stepKey: "run_1:s", attempt: 1, stepStarts: 1, connections });
const nodes = [
  { name: "create-page", contract: createContract, path: "/v1/pages", run: (c: any) => create({ databaseId: FAKE_DB, properties: {} }, c) },
  { name: "query-database", contract: queryContract, path: "/v1/databases/*/query", run: (c: any) => query({ databaseId: FAKE_DB }, c) },
  { name: "update-page", contract: updateContract, path: "/v1/pages/*", run: (c: any) => update({ pageId: "p1", archived: false }, c) },
];

for (const n of nodes)
  describe(n.name, () => {
    test("a wrong token: unauthorized, and the message does not carry it", async () => {
      const e = await failure(n.run(ctx(conn({ token: "secret_wrong-token" }))), n.contract, FAKE_TOKEN);
      expect(e).toMatchObject({ code: "unauthorized", message: "API token is invalid." });
      expect(e.message).not.toContain("wrong-token");
    });

    test("429: rate_limited, with Notion's Retry-After", async () => {
      fake.limit(7);
      const e = await failure(n.run(ctx()), n.contract, FAKE_TOKEN);
      expect(e.code).toBe("rate_limited");
      expect(e.message).toContain("retry after 7 s");
    });

    test("a 5xx: upstream_unavailable", async () => {
      fake.script({ path: n.path, status: 503, body: { object: "error", status: 503, code: "service_unavailable", message: "Notion is unavailable." } });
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
      const e: any = await n.run(ctx({ notion: { apiBase: fake.url } })).catch((e: unknown) => e);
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
