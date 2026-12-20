// firebase/firestore-set@1 against the fake Firestore: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_PROJECT, FAKE_TOKEN, SEED_TIME, startFakeFirebase } from "../fake/server";
import contract from "../nodes/v1/firebase/firestore-set/firestore-set.contract.json";
import execute from "../nodes/v1/firebase/firestore-set/firestore-set";
import { ctxFor, failure, fitsContract } from "./helpers";

const fake = startFakeFirebase();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = ctxFor(fake.url);
const fail = (p: Promise<unknown>, secret?: string) => failure(p, contract.errors, secret);
const DOC = `/v1/projects/${FAKE_PROJECT}/databases/(default)/documents/users/ada`;

test("without merge the document becomes data, every JSON type written as its Firestore value", async () => {
  const data = { name: "Ada", born: 1815, score: 9.5, admin: false, manager: null, tags: ["a", 1], address: { city: "Paris" } };
  const out = await execute({ path: "users/ada", data }, ctx());
  expect(out).toEqual({ path: "users/ada", createTime: SEED_TIME, updateTime: expect.any(String) });
  expect(out.updateTime).not.toBe(SEED_TIME);
  fitsContract(out, contract.output);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "PATCH", path: DOC });
  expect([...r.query]).toEqual([]);
  expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  expect(r.body).toEqual({
    fields: {
      name: { stringValue: "Ada" },
      born: { integerValue: "1815" },
      score: { doubleValue: 9.5 },
      admin: { booleanValue: false },
      manager: { nullValue: null },
      tags: { arrayValue: { values: [{ stringValue: "a" }, { integerValue: "1" }] } },
      address: { mapValue: { fields: { city: { stringValue: "Paris" } } } },
    },
  });
  expect(Object.keys(fake.docs.get("users/ada")!.fields).sort()).toEqual(Object.keys(data).sort());
});

test("a missing document is created", async () => {
  const out = await execute({ path: "users/grace/orders/1", data: { total: 12 } }, ctx());
  expect(out.createTime).toBe(out.updateTime);
  expect(fake.docs.get("users/grace/orders/1")!.fields).toEqual({ total: { integerValue: "12" } });
});

test("a number past 2^53 goes as a double, not a rounded integer", async () => {
  await execute({ path: "users/ada", data: { n: 2 ** 60 } }, ctx());
  expect(fake.requests[0]!.body.fields.n).toEqual({ doubleValue: 2 ** 60 });
});

test("merge changes only the leaves in data, nested and odd keys included", async () => {
  await execute({ path: "users/ada", data: { name: "Ada K.", address: { city: "Paris" }, "odd-key": 1, "a`b": 2 }, merge: true }, ctx());
  expect(fake.requests[0]!.query.getAll("updateMask.fieldPaths")).toEqual(["name", "address.city", "`odd-key`", "`a\\`b`"]);
  const fields = fake.docs.get("users/ada")!.fields;
  expect(fields.name).toEqual({ stringValue: "Ada K." });
  expect(fields.address).toEqual({ mapValue: { fields: { city: { stringValue: "Paris" }, zip: { stringValue: "W1" } } } });
  expect(fields["odd-key"]).toEqual({ integerValue: "1" });
  expect(fields["a`b"]).toEqual({ integerValue: "2" });
  expect(fields.born).toEqual({ integerValue: "1815" }); // untouched
});

test("merge with an empty map sets that map", async () => {
  await execute({ path: "users/ada", data: { address: {} }, merge: true }, ctx());
  expect(fake.requests[0]!.query.getAll("updateMask.fieldPaths")).toEqual(["address"]);
  expect(fake.docs.get("users/ada")!.fields.address).toEqual({ mapValue: { fields: {} } });
});

test("a replayed step writes again and leaves the same document", async () => {
  const input = { path: "users/ada", data: { name: "Ada", visits: 3 }, merge: true };
  await execute(input, ctx());
  const once = structuredClone(fake.docs.get("users/ada")!.fields);
  await execute(input, ctx({ stepStarts: 2, attempt: 2 }));
  expect(fake.requests).toHaveLength(2);
  expect(fake.docs.get("users/ada")!.fields).toEqual(once);
});

describe("errors", () => {
  test("merge with no field: invalid_input, nothing sent (it would empty the document)", async () => {
    const e = await fail(execute({ path: "users/ada", data: {}, merge: true }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("an array inside an array: invalid_input, in Firestore's words", async () => {
    const e = await fail(execute({ path: "users/ada", data: { grid: [[1, 2]] } }, ctx()));
    expect(e).toMatchObject({ code: "invalid_input" });
    expect(e.message).toContain("array value in an array value");
  });

  test("a wrong token: unauthorized, and the message does not carry it", async () => {
    const wrong = { firebase: { projectId: FAKE_PROJECT, accessToken: "wrong-token-123", apiBase: fake.url } };
    const e = await fail(execute({ path: "users/ada", data: { a: 1 } }, ctx({ connections: wrong })), "wrong-token-123");
    expect(e.code).toBe("unauthorized");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: DOC, status: 429, body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded." } } });
    expect((await fail(execute({ path: "users/ada", data: { a: 1 } }, ctx()))).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable, the write may have landed", async () => {
    fake.script({ path: DOC, status: 500 });
    const e = await fail(execute({ path: "users/ada", data: { a: 1 } }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: DOC, drop: true });
    expect((await fail(execute({ path: "users/ada", data: { a: 1 } }, ctx()))).code).toBe("upstream_unavailable");
  });
});

test("each other status answers its common code", async () => {
  const cases = [[403, "forbidden"], [404, "not_found"], [409, "conflict"], [412, "conflict"], [418, "provider_rejected"]] as const;
  for (const [status, code] of cases) {
    fake.script({ path: DOC, status, body: { error: { code: status, status: "X", message: "no" } } });
    expect((await fail(execute({ path: "users/ada", data: { a: 1 } }, ctx()))).code).toBe(code);
  }
});
