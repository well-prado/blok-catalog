// airtable/list-records@1 against the fake Airtable API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { CREATED, FAKE_BASE, FAKE_TABLE, FAKE_TABLE_ID, FAKE_TOKEN, startFakeAirtable } from "../fake/server";
import contract from "../nodes/v1/airtable/list-records/list-records.contract.json";
import execute from "../nodes/v1/airtable/list-records/list-records";
import { failure, fits } from "./contract";

const fake = startFakeAirtable();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = { stepKey: "run_1:list", attempt: 1, stepStarts: 1, connections: { airtable: { token: FAKE_TOKEN, apiBase: fake.url } } };
const at = { baseId: FAKE_BASE, table: FAKE_TABLE };

test("pages through a table with pageSize and offset, the token only in the Authorization header", async () => {
  const [a, b, c] = ["Ada", "Bob", "Cy"].map((Name) => fake.add({ Name }));
  const first = await execute({ ...at, pageSize: 2 }, ctx);
  fits(first, contract.output);
  expect(first).toEqual({
    records: [
      { id: a!.id, createdTime: CREATED, fields: { Name: "Ada" } },
      { id: b!.id, createdTime: CREATED, fields: { Name: "Bob" } },
    ],
    offset: `itr0/${c!.id}`,
  });
  const second = await execute({ ...at, pageSize: 2, offset: first.offset! }, ctx);
  expect(second).toEqual({ records: [{ id: c!.id, createdTime: CREATED, fields: { Name: "Cy" } }], offset: null });
  const req = fake.requests[1]!;
  expect(req).toMatchObject({ method: "GET", path: `/v0/${FAKE_BASE}/${FAKE_TABLE}` });
  expect(Object.fromEntries(req.query)).toEqual({ pageSize: "2", offset: first.offset! });
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
});

test("sends filterByFormula and view, and a table name with spaces is encoded", async () => {
  fake.add({ Name: "Ada", Email: "ada@example.com" });
  fake.add({ Name: "Bob", Email: "bob@example.com" });
  const out = await execute({ baseId: FAKE_BASE, table: FAKE_TABLE_ID, filterByFormula: "{Email} = 'bob@example.com'", view: "Grid view" }, ctx);
  expect(out.records.map((r) => r.fields)).toEqual([{ Name: "Bob", Email: "bob@example.com" }]);
  expect(Object.fromEntries(fake.requests[0]!.query)).toEqual({ filterByFormula: "{Email} = 'bob@example.com'", view: "Grid view" });
  await execute({ baseId: FAKE_BASE, table: "My Table" }, ctx).catch(() => {});
  expect(fake.requests[1]!.path).toBe(`/v0/${FAKE_BASE}/My%20Table`);
});

test("an invalid formula: airtable_refused, in Airtable's words", async () => {
  const e = await failure(execute({ ...at, filterByFormula: "NOPE(" }, ctx), contract, FAKE_TOKEN);
  expect(e).toMatchObject({ code: "airtable_refused", message: "The formula for filtering records is invalid" });
});

test("an unknown base or table (403 INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND): airtable_not_found", async () => {
  expect((await failure(execute({ ...at, table: "Nope" }, ctx), contract, FAKE_TOKEN)).code).toBe("airtable_not_found");
  expect((await failure(execute({ ...at, baseId: "appNOPE" }, ctx), contract, FAKE_TOKEN)).code).toBe("airtable_not_found");
});

test("a 403 for missing permissions: airtable_refused", async () => {
  fake.script({ path: "/v0/*/*", status: 403, body: { error: { type: "INVALID_PERMISSIONS", message: "You are not permitted to perform this operation" } } });
  expect((await failure(execute(at, ctx), contract, FAKE_TOKEN)).code).toBe("airtable_refused");
});
