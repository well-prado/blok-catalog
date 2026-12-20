// The failures both shippo nodes share, against the fake: wrong token, 403, 429, 5xx, a dropped connection, nothing listening.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeShippo } from "../fake/server";
import buyContract from "../nodes/v1/shippo/buy-label/buy-label.contract.json";
import buy from "../nodes/v1/shippo/buy-label/buy-label";
import quoteContract from "../nodes/v1/shippo/quote/quote.contract.json";
import quote from "../nodes/v1/shippo/quote/quote";
import { failure } from "./contract";
import { conn, shipment } from "./helpers";

const fake = startFakeShippo();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (connections: unknown = conn(fake.url)) => ({ stepKey: "run_1:s", attempt: 1, stepStarts: 1, connections });
const nodes = [
  { name: "quote", contract: quoteContract, path: "/shipments", run: (c: any) => quote(shipment, c) },
  { name: "buy-label", contract: buyContract, path: "/rates/*", run: (c: any) => buy({ rateId: "c".repeat(32) }, c) },
];

for (const n of nodes)
  describe(n.name, () => {
    test("a wrong token: unauthorized, and the message carries no token", async () => {
      const e = await failure(n.run(ctx(conn(fake.url, { apiToken: "shippo_wrong_token" }))), n.contract, FAKE_TOKEN);
      expect(e).toMatchObject({ code: "unauthorized" });
      expect(e.message).toContain("Invalid token.");
      expect(e.message).not.toContain("shippo_wrong_token");
    });

    test("no apiToken: a configuration error, nothing sent", async () => {
      const e: any = await n.run(ctx({ shippo: { apiBase: fake.url } })).catch((e: unknown) => e);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBeUndefined();
      expect(fake.requests).toHaveLength(0);
    });

    test("403: forbidden", async () => {
      fake.script({ path: n.path, status: 403, body: { detail: "You do not have permission to perform this action." } });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("forbidden");
    });

    test("429: rate_limited, with when to retry", async () => {
      fake.script({ path: n.path, status: 429, body: { detail: "Request was throttled." } });
      const e = await failure(n.run(ctx()), n.contract, FAKE_TOKEN);
      expect(e.code).toBe("rate_limited");
      expect(e.message).toContain("retry after");
    });

    test("a 5xx: upstream_unavailable", async () => {
      fake.script({ path: n.path, status: 500 });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
    });

    test("a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: n.path, drop: true, times: 3 });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
    });

    test("nothing listening: upstream_unavailable, nothing was sent", async () => {
      const e = await failure(n.run(ctx(conn("http://127.0.0.1:1"))), n.contract, FAKE_TOKEN);
      expect(e.code).toBe("upstream_unavailable");
      expect(e.message).toContain("nothing was sent");
    });
  });
