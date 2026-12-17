// airtable/create-records@1 against the fake Airtable API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { CREATED, FAKE_BASE, FAKE_TABLE, FAKE_TOKEN, startFakeAirtable } from "../fake/server";
import contract from "../nodes/v1/airtable/create-records/create-records.contract.json";
import execute from "../nodes/v1/airtable/create-records/create-records";
import { failure, fits } from "./contract";

const fake = startFakeAirtable();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  stepKey: "run_1:create",
  attempt: 1,
  stepStarts: 1,
  connections: { airtable: { token: FAKE_TOKEN, apiBase: fake.url } },
  ...over,
});
const at = { baseId: FAKE_BASE, table: FAKE_TABLE };

test("creates the records in one call and answers them", async () => {
  const records = [{ fields: { Name: "Ada", Score: 3 } }, { fields: { Name: "Bob" } }];
  const out = await execute({ ...at, records, typecast: true }, ctx());
  fits(out, contract.output);
  expect(out).toEqual({
    status: "created",
    records: [
      { id: "rec00000000000001", createdTime: CREATED, fields: { Name: "Ada", Score: 3 } },
      { id: "rec00000000000002", createdTime: CREATED, fields: { Name: "Bob" } },
    ],
  });
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({ method: "POST", path: `/v0/${FAKE_BASE}/${FAKE_TABLE}`, body: { records, typecast: true } });
  expect(fake.rows.size).toBe(2);
});

test("a step that started before creates nothing and answers maybe_created", async () => {
  const out = await execute({ ...at, records: [{ fields: { Name: "Ada" } }] }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_created" });
  expect(fake.requests).toHaveLength(0);
});

test("an unknown field: airtable_refused (422), in Airtable's words", async () => {
  const e = await failure(execute({ ...at, records: [{ fields: { Nope: 1 } }] }, ctx()), contract, FAKE_TOKEN);
  expect(e).toMatchObject({ code: "airtable_refused", message: 'Unknown field name: "Nope"' });
});

test("more than 10 records: airtable_refused, as the API answers", async () => {
  const records = Array.from({ length: 11 }, () => ({ fields: { Name: "x" } }));
  expect((await failure(execute({ ...at, records }, ctx()), contract, FAKE_TOKEN)).code).toBe("airtable_refused");
});

test("a dropped connection: airtable_unreachable, and the records may have been created", async () => {
  fake.script({ path: "/v0/*/*", drop: true });
  const e = await failure(execute({ ...at, records: [{ fields: { Name: "Ada" } }] }, ctx()), contract, FAKE_TOKEN);
  expect(e.code).toBe("airtable_unreachable");
  expect(e.message).toContain("may have been created");
});
