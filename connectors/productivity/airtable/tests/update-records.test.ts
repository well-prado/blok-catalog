// airtable/update-records@1 against the fake Airtable API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { CREATED, FAKE_BASE, FAKE_TABLE, FAKE_TOKEN, startFakeAirtable } from "../fake/server";
import contract from "../nodes/v1/airtable/update-records/update-records.contract.json";
import execute from "../nodes/v1/airtable/update-records/update-records";
import { failure, fits } from "./contract";

const fake = startFakeAirtable();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (stepStarts = 1) => ({ stepKey: "run_1:upsert", attempt: stepStarts, stepStarts, connections: { airtable: { token: FAKE_TOKEN, apiBase: fake.url } } });
const at = { baseId: FAKE_BASE, table: FAKE_TABLE };

test("upserts on fieldsToMergeOn: updates the match, creates the rest, and says which", async () => {
  const ada = fake.add({ Name: "Ada", Email: "ada@example.com" });
  const records = [{ fields: { Email: "ada@example.com", Score: 9 } }, { fields: { Email: "bob@example.com", Name: "Bob" } }];
  const out = await execute({ ...at, records, fieldsToMergeOn: ["Email"] }, ctx());
  fits(out, contract.output);
  expect(out).toEqual({
    records: [
      { id: ada.id, createdTime: CREATED, fields: { Name: "Ada", Email: "ada@example.com", Score: 9 } },
      { id: "rec00000000000002", createdTime: CREATED, fields: { Email: "bob@example.com", Name: "Bob" } },
    ],
    createdRecords: ["rec00000000000002"],
    updatedRecords: [ada.id],
  });
  expect(fake.requests[0]).toMatchObject({
    method: "PATCH",
    path: `/v0/${FAKE_BASE}/${FAKE_TABLE}`,
    body: { records, performUpsert: { fieldsToMergeOn: ["Email"] } },
  });
});

test("a replayed upsert writes the same records again and creates no duplicate", async () => {
  const input = { ...at, records: [{ fields: { Email: "ada@example.com", Score: 1 } }], fieldsToMergeOn: ["Email"] };
  const first = await execute(input, ctx(1));
  const again = await execute(input, ctx(2));
  expect(again.records).toEqual(first.records);
  expect(again).toMatchObject({ createdRecords: [], updatedRecords: [first.records[0]!.id] });
  expect(fake.rows.size).toBe(1);
});

test("updates by record id without an upsert; every id counts as updated", async () => {
  const ada = fake.add({ Name: "Ada" });
  const out = await execute({ ...at, records: [{ id: ada.id, fields: { Score: 2 } }] }, ctx());
  expect(out).toEqual({ records: [{ id: ada.id, createdTime: CREATED, fields: { Name: "Ada", Score: 2 } }], createdRecords: [], updatedRecords: [ada.id] });
  expect(fake.requests[0]!.body).toEqual({ records: [{ id: ada.id, fields: { Score: 2 } }] });
});

test("an unknown record id: airtable_not_found", async () => {
  expect((await failure(execute({ ...at, records: [{ id: "recNOPE", fields: { Score: 1 } }] }, ctx()), contract, FAKE_TOKEN)).code).toBe(
    "airtable_not_found",
  );
});

test("no id and no fieldsToMergeOn: airtable_refused (422)", async () => {
  const e = await failure(execute({ ...at, records: [{ fields: { Score: 1 } }] }, ctx()), contract, FAKE_TOKEN);
  expect(e).toMatchObject({ code: "airtable_refused", message: 'Could not find field "id" in the request body' });
});

test("two records match the merge fields: airtable_refused", async () => {
  fake.add({ Email: "x@example.com" });
  fake.add({ Email: "x@example.com" });
  const input = { ...at, records: [{ fields: { Email: "x@example.com", Score: 1 } }], fieldsToMergeOn: ["Email"] };
  expect((await failure(execute(input, ctx()), contract, FAKE_TOKEN)).code).toBe("airtable_refused");
});
