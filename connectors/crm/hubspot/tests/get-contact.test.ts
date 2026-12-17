// hubspot/get-contact@1 against the fake HubSpot API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { CREATED, FAKE_TOKEN, UPDATED, startFakeHubSpot } from "../fake/server";
import contract from "../nodes/v1/hubspot/get-contact/get-contact.contract.json";
import execute from "../nodes/v1/hubspot/get-contact/get-contact";
import upsert from "../nodes/v1/hubspot/upsert-contact/upsert-contact";
import { failure, fits } from "./contract";

const fake = startFakeHubSpot();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = { stepKey: "run_1:get", attempt: 1, stepStarts: 1, connections: { hubspot: { token: FAKE_TOKEN, apiBase: fake.url } } };

test("reads a contact by id with HubSpot's default properties", async () => {
  await upsert({ email: "ada@example.com", properties: { firstname: "Ada", phone: "1" } }, ctx);
  const out = await execute({ id: "101" }, ctx);
  fits(out, contract.output);
  expect(out).toEqual({
    id: "101",
    properties: { createdate: CREATED, email: "ada@example.com", firstname: "Ada", hs_object_id: "101", lastmodifieddate: CREATED },
    createdAt: CREATED,
    updatedAt: CREATED,
    archived: false,
  });
  expect(fake.requests.at(-1)).toMatchObject({ method: "GET", path: "/crm/v3/objects/contacts/101" });
});

test("reads a contact by email (idProperty=email) with the asked properties, unset ones null", async () => {
  await upsert({ email: "ada@example.com", properties: { firstname: "Ada" } }, ctx);
  await upsert({ email: "ada@example.com", properties: { phone: "1" } }, ctx);
  const out = await execute({ email: "ada@example.com", properties: ["phone", "company"] }, ctx);
  expect(out).toMatchObject({ id: "101", properties: { phone: "1", company: null }, updatedAt: UPDATED });
  const req = fake.requests.at(-1)!;
  expect(req.path).toBe("/crm/v3/objects/contacts/ada%40example.com");
  expect(Object.fromEntries(req.query)).toEqual({ idProperty: "email", properties: "phone,company" });
});

test("an unknown contact: hubspot_not_found", async () => {
  expect((await failure(execute({ email: "nobody@example.com" }, ctx), contract, FAKE_TOKEN)).code).toBe("hubspot_not_found");
  expect((await failure(execute({ id: "999" }, ctx), contract, FAKE_TOKEN)).code).toBe("hubspot_not_found");
});

test("a 403 for a missing scope: hubspot_refused", async () => {
  fake.script({ path: "/crm/v3/objects/contacts/*", status: 403, body: { status: "error", category: "MISSING_SCOPES", message: "This app hasn't been granted all required scopes" } });
  expect((await failure(execute({ id: "101" }, ctx), contract, FAKE_TOKEN)).code).toBe("hubspot_refused");
});
