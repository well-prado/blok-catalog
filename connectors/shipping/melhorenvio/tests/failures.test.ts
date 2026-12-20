// The failures every melhorenvio node shares, against the fake: wrong token, no User-Agent, 403, 404, 429, 5xx,
// a dropped connection, nothing listening.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeMelhorEnvio } from "../fake/server";
import buyContract from "../nodes/v1/melhorenvio/buy-label/buy-label.contract.json";
import buy from "../nodes/v1/melhorenvio/buy-label/buy-label";
import quoteContract from "../nodes/v1/melhorenvio/quote/quote.contract.json";
import quote from "../nodes/v1/melhorenvio/quote/quote";
import trackContract from "../nodes/v1/melhorenvio/track/track.contract.json";
import track from "../nodes/v1/melhorenvio/track/track";
import { failure } from "./contract";
import { box, conn, party } from "./helpers";

const fake = startFakeMelhorEnvio();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (connections: unknown = conn(fake.url)) => ({ stepKey: "run_1:s", attempt: 1, stepStarts: 1, connections });
const nodes = [
  { name: "quote", contract: quoteContract, path: "/api/v2/me/shipment/calculate", run: (c: any) => quote({ from: { postalCode: "01001000" }, to: { postalCode: "20040020" }, package: box }, c) },
  { name: "buy-label", contract: buyContract, path: "/api/v2/me/cart", run: (c: any) => buy({ serviceId: 1, from: party("01001000", "L"), to: party("20040020", "A"), volumes: [box], nonCommercial: true }, c) },
  { name: "track", contract: trackContract, path: "/api/v2/me/shipment/tracking", run: (c: any) => track({ orderIds: ["x-1"] }, c) },
];

for (const n of nodes)
  describe(n.name, () => {
    test("a wrong token: unauthorized, and the message carries no token", async () => {
      const e = await failure(n.run(ctx(conn(fake.url, { token: "wrong-me-token" }))), n.contract, FAKE_TOKEN);
      expect(e).toMatchObject({ code: "unauthorized" });
      expect(e.message).toContain("Unauthenticated.");
      expect(e.message).not.toContain("wrong-me-token");
    });

    test("no token or no userAgent in the connection: a configuration error, nothing sent", async () => {
      for (const over of [{ token: undefined }, { userAgent: undefined }]) {
        const e: any = await n.run(ctx(conn(fake.url, over))).catch((e: unknown) => e);
        expect(e).toBeInstanceOf(Error);
        expect(e.code).toBeUndefined();
      }
      expect(fake.requests).toHaveLength(0);
    });

    test("403: forbidden", async () => {
      fake.script({ path: n.path, status: 403, body: { message: "This action is unauthorized." } });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("forbidden");
    });

    test("404: not_found", async () => {
      fake.script({ path: n.path, status: 404, body: { message: "Not Found" } });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("not_found");
    });

    test("429: rate_limited, with when to retry", async () => {
      fake.script({ path: n.path, status: 429, body: { message: "Too Many Attempts." } });
      const e = await failure(n.run(ctx()), n.contract, FAKE_TOKEN);
      expect(e.code).toBe("rate_limited");
      expect(e.message).toContain("retry after");
    });

    test("a 5xx: upstream_unavailable", async () => {
      fake.script({ path: n.path, status: 500 });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
    });

    test("a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: n.path, drop: true });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
    });

    test("nothing listening: upstream_unavailable, nothing was sent", async () => {
      const e = await failure(n.run(ctx(conn("http://127.0.0.1:1"))), n.contract, FAKE_TOKEN);
      expect(e.code).toBe("upstream_unavailable");
      expect(e.message).toContain("nothing was sent");
    });
  });
