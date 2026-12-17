// hubspot/upsert-contact@1 against the fake HubSpot API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeHubSpot } from "../fake/server";
import contract from "../nodes/v1/hubspot/upsert-contact/upsert-contact.contract.json";
import execute from "../nodes/v1/hubspot/upsert-contact/upsert-contact";
import { failure, fits } from "./contract";

const fake = startFakeHubSpot();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (stepStarts = 1) => ({ stepKey: "run_1:upsert", attempt: stepStarts, stepStarts, connections: { hubspot: { token: FAKE_TOKEN, apiBase: fake.url } } });

test("creates the contact by email with the batch upsert, the token only in the Authorization header", async () => {
  const out = await execute({ email: "ada@example.com", properties: { firstname: "Ada" } }, ctx());
  fits(out, contract.output);
  expect(out).toEqual({ status: "created", id: "101", email: "ada@example.com" });
  const req = fake.requests[0]!;
  expect(req).toMatchObject({
    method: "POST",
    path: "/crm/v3/objects/contacts/batch/upsert",
    body: { inputs: [{ idProperty: "email", id: "ada@example.com", properties: { firstname: "Ada" } }] },
  });
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  expect(fake.contacts.get("101")!.properties).toMatchObject({ email: "ada@example.com", firstname: "Ada" });
});

test("the same email again updates the same contact: a replayed step creates no duplicate", async () => {
  await execute({ email: "ada@example.com", properties: { firstname: "Ada" } }, ctx(1));
  const again = await execute({ email: "ada@example.com", properties: { lastname: "Lovelace" } }, ctx(2));
  expect(again).toEqual({ status: "updated", id: "101", email: "ada@example.com" });
  expect(fake.contacts.size).toBe(1);
  expect(fake.contacts.get("101")!.properties).toMatchObject({ firstname: "Ada", lastname: "Lovelace" });
});

test("an invalid email: hubspot_refused (400 VALIDATION_ERROR), in HubSpot's words", async () => {
  const e = await failure(execute({ email: "not-an-email" }, ctx()), contract, FAKE_TOKEN);
  expect(e.code).toBe("hubspot_refused");
  expect(e.message).toContain("INVALID_EMAIL");
});

test("an unknown property: hubspot_refused", async () => {
  const e = await failure(execute({ email: "ada@example.com", properties: { nope: "1" } }, ctx()), contract, FAKE_TOKEN);
  expect(e.code).toBe("hubspot_refused");
  expect(e.message).toContain("PROPERTY_DOESNT_EXIST");
});

test("a 207 with the input in errors: hubspot_refused with its message", async () => {
  fake.script({
    path: "/crm/v3/objects/contacts/batch/upsert",
    status: 207,
    body: { status: "COMPLETE", results: [], numErrors: 1, errors: [{ status: "error", category: "VALIDATION_ERROR", message: "Contact is locked" }] },
  });
  expect(await failure(execute({ email: "ada@example.com" }, ctx()), contract, FAKE_TOKEN)).toMatchObject({ code: "hubspot_refused", message: "Contact is locked" });
});

test("a 409 conflict: hubspot_refused", async () => {
  fake.script({ path: "/crm/v3/objects/contacts/batch/upsert", status: 409, body: { status: "error", category: "CONFLICT", message: "Contact already exists" } });
  expect((await failure(execute({ email: "ada@example.com" }, ctx()), contract, FAKE_TOKEN)).code).toBe("hubspot_refused");
});
