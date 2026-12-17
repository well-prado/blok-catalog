// hubspot/create-deal@1 against the fake HubSpot API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { CREATED, FAKE_TOKEN, startFakeHubSpot } from "../fake/server";
import contract from "../nodes/v1/hubspot/create-deal/create-deal.contract.json";
import execute from "../nodes/v1/hubspot/create-deal/create-deal";
import upsert from "../nodes/v1/hubspot/upsert-contact/upsert-contact";
import { failure, fits } from "./contract";

const fake = startFakeHubSpot();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  stepKey: "run_1:deal",
  attempt: 1,
  stepStarts: 1,
  connections: { hubspot: { token: FAKE_TOKEN, apiBase: fake.url } },
  ...over,
});
const properties = { dealname: "Annual plan", amount: "1200", dealstage: "appointmentscheduled" };

test("creates the deal once, associated with the contact, and answers its id", async () => {
  const { id: contactId } = await upsert({ email: "ada@example.com" }, ctx());
  const out = await execute({ properties, contactId }, ctx());
  fits(out, contract.output);
  expect(out).toEqual({ status: "created", id: "102", createdAt: CREATED });
  expect(fake.requestsTo("/crm/v3/objects/deals")[0]).toMatchObject({
    method: "POST",
    body: { properties, associations: [{ to: { id: contactId }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 3 }] }] },
  });
  expect(fake.deals.get("102")!.contactIds).toEqual([contactId]);
});

test("without a contact it sends no associations", async () => {
  await execute({ properties }, ctx());
  expect(fake.requests[0]!.body).toEqual({ properties });
});

test("a step that started before creates nothing and answers maybe_created", async () => {
  expect(await execute({ properties }, ctx({ stepStarts: 2, attempt: 2 }))).toEqual({ status: "maybe_created" });
  expect(fake.requests).toHaveLength(0);
});

test("an unknown contact to associate: hubspot_refused", async () => {
  expect((await failure(execute({ properties, contactId: "999" }, ctx()), contract, FAKE_TOKEN)).code).toBe("hubspot_refused");
});

test("an unknown property: hubspot_refused, in HubSpot's words", async () => {
  const e = await failure(execute({ properties: { ...properties, nope: "1" } as any }, ctx()), contract, FAKE_TOKEN);
  expect(e.code).toBe("hubspot_refused");
  expect(e.message).toContain('Property \\"nope\\" does not exist');
});

test("a dropped connection: hubspot_unreachable, and the deal may have been created", async () => {
  fake.script({ path: "/crm/v3/objects/deals", drop: true });
  const e = await failure(execute({ properties }, ctx()), contract, FAKE_TOKEN);
  expect(e.code).toBe("hubspot_unreachable");
  expect(e.message).toContain("may have been created");
});
