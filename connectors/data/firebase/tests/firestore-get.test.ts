// firebase/firestore-get@1 against the fake Firestore: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_PROJECT, FAKE_TOKEN, SEED_TIME, startFakeFirebase } from "../fake/server";
import contract from "../nodes/v1/firebase/firestore-get/firestore-get.contract.json";
import execute from "../nodes/v1/firebase/firestore-get/firestore-get";
import { ctxFor, failure, fitsContract } from "./helpers";

const fake = startFakeFirebase();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = ctxFor(fake.url);
const fail = (p: Promise<unknown>, secret?: string) => failure(p, contract.errors, secret);
const conn = (over: Record<string, unknown>) => ({
  connections: { firebase: { projectId: FAKE_PROJECT, accessToken: FAKE_TOKEN, apiBase: fake.url, ...over } },
});

test("reads a document with the bearer token and answers every value type as plain JSON", async () => {
  const out = await execute({ path: "users/ada" }, ctx());
  expect(out).toEqual({
    path: "users/ada",
    data: {
      name: "Ada Lovelace",
      born: 1815,
      big: "9007199254740993", // past 2^53: kept exact, as a string
      score: 9.5,
      admin: true,
      manager: null,
      joined: "1833-06-05T00:00:00Z",
      home: { latitude: 51.5, longitude: -0.12 },
      tags: ["math", "poetry"],
      none: [],
      address: { city: "London", zip: "W1" },
      prefs: {},
    },
    createTime: SEED_TIME,
    updateTime: SEED_TIME,
  });
  fitsContract(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "GET", path: `/v1/projects/${FAKE_PROJECT}/databases/(default)/documents/users/ada` });
  expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
});

test("each path segment is encoded, the slashes kept", async () => {
  const out = await execute({ path: "cities/San José" }, ctx());
  expect(out.data).toEqual({ name: "San José" });
  expect(fake.requests[0]!.path).toEndWith("/documents/cities/San%20Jos%C3%A9");
});

test("the path pattern takes documents, nested ones included, and refuses collections", () => {
  const re = new RegExp(contract.input.properties.path.pattern);
  for (const ok of ["users/ada", "users/ada/orders/42"]) expect(re.test(ok)).toBe(true);
  for (const bad of ["users", "users/ada/orders", "/users/ada", "users//ada", "users/ada/"]) expect(re.test(bad)).toBe(false);
});

test("no accessToken in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute({ path: "users/ada" }, ctx(conn({ accessToken: undefined }))).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("a missing document: not_found, in Firestore's words", async () => {
    const e = await fail(execute({ path: "users/nobody" }, ctx()));
    expect(e.code).toBe("not_found");
    expect(e.message).toContain("users/nobody\" not found");
  });

  test("a wrong token: unauthorized, and the message does not carry it", async () => {
    const e = await fail(execute({ path: "users/ada" }, ctx(conn({ accessToken: "wrong-token-123" }))), "wrong-token-123");
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("UNAUTHENTICATED");
  });

  test("a project the token cannot reach: forbidden", async () => {
    const e = await fail(execute({ path: "users/ada" }, ctx(conn({ projectId: "other-project" }))));
    expect(e).toMatchObject({ code: "forbidden" });
    expect(e.message).toContain("PERMISSION_DENIED");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/v1/projects/*/databases/*/documents/users/ada", status: 429, body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded." } } });
    expect((await fail(execute({ path: "users/ada" }, ctx()))).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/v1/projects/*/databases/*/documents/users/ada", status: 503, body: { error: { code: 503, status: "UNAVAILABLE", message: "The service is currently unavailable." } } });
    expect((await fail(execute({ path: "users/ada" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v1/projects/*/databases/*/documents/users/ada", drop: true, times: 2 }); // Bun's fetch may resend a GET once
    expect((await fail(execute({ path: "users/ada" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await fail(execute({ path: "users/ada" }, ctx(conn({ apiBase: "http://127.0.0.1:1" }))))).code).toBe("upstream_unavailable");
  });
});

test("each other status answers its common code", async () => {
  for (const [status, code] of [[400, "invalid_input"], [418, "provider_rejected"]] as const) {
    fake.script({ path: "/v1/projects/*/databases/*/documents/users/ada", status, body: { error: { code: status, status: "X", message: "no" } } });
    expect((await fail(execute({ path: "users/ada" }, ctx()))).code).toBe(code);
  }
});
