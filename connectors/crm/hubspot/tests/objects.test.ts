// The hubspot nodes against the fake HubSpot: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/objects";
import searchObjects from "../nodes/v1/hubspot/search-objects/search-objects";
import searchObjectsContract from "../nodes/v1/hubspot/search-objects/search-objects.contract.json";
import getObject from "../nodes/v1/hubspot/get-object/get-object";
import getObjectContract from "../nodes/v1/hubspot/get-object/get-object.contract.json";
import createObject from "../nodes/v1/hubspot/create-object/create-object";
import createObjectContract from "../nodes/v1/hubspot/create-object/create-object.contract.json";
import updateObject from "../nodes/v1/hubspot/update-object/update-object";
import updateObjectContract from "../nodes/v1/hubspot/update-object/update-object.contract.json";
import archiveObject from "../nodes/v1/hubspot/archive-object/archive-object";
import archiveObjectContract from "../nodes/v1/hubspot/archive-object/archive-object.contract.json";
import linkObjects from "../nodes/v1/hubspot/link-objects/link-objects";
import linkObjectsContract from "../nodes/v1/hubspot/link-objects/link-objects.contract.json";
import addNote from "../nodes/v1/hubspot/add-note/add-note";
import addNoteContract from "../nodes/v1/hubspot/add-note/add-note.contract.json";
import verifyWebhook from "../nodes/v1/hubspot/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/hubspot/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./failures";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-hubspot-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { hubspot: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("hubspot/search-objects@1", () => {
  const input = { objectType: "deals", filters: [ { property: "amount", operator: "GT", value: "50" } ], properties: [ "dealname", "amount" ], sortBy: "createdate", descending: true, limit: 10 };

  test("POST /crm/v3/objects/deals/search: what it sends and what it answers", async () => {
    const out = await searchObjects(input as any, ctx());
    expect(out).toEqual({ total: 1, objects: [ { id: "9", properties: { dealname: "Big", amount: "100" }, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", archived: false } ], nextAfter: "10" } as any);
    fits(out, searchObjectsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/crm/v3/objects/deals/search");
    expect(req.body).toEqual({ filterGroups: [ { filters: [ { propertyName: "amount", operator: "GT", value: "50" } ] } ], properties: [ "dealname", "amount" ], limit: 10, sorts: [ { propertyName: "createdate", direction: "DESCENDING" } ] });
  });
});

describe("hubspot/get-object@1", () => {
  const input = { objectType: "deals", objectId: "9", properties: [ "dealname", "amount" ], associations: [ "contacts" ] };

  test("GET /crm/v3/objects/deals/9: what it sends and what it answers", async () => {
    const out = await getObject(input as any, ctx());
    expect(out).toEqual({ object: { id: "9", properties: { dealname: "Big", amount: "100" }, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", archived: false }, links: [ { objectType: "contacts", objectId: "42" } ] } as any);
    fits(out, getObjectContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/crm/v3/objects/deals/9");
    expect(Object.fromEntries(req.query)).toEqual({ properties: "dealname,amount", associations: "contacts" });
  });
});

describe("hubspot/create-object@1", () => {
  const input = { objectType: "tickets", properties: { subject: "Broken", hs_pipeline_stage: "1" }, linkTo: [ { objectType: "contacts", objectId: "42" } ] };

  test("POST /crm/v3/objects/tickets: what it sends and what it answers", async () => {
    const out = await createObject(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "9" } as any);
    fits(out, createObjectContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/crm/v3/objects/tickets");
    expect(req.body).toEqual({ properties: { subject: "Broken", hs_pipeline_stage: "1" }, associations: [ { to: { id: "42" }, types: [ { associationCategory: "HUBSPOT_DEFINED", associationTypeId: 16 } ] } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createObject(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createObjectContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("hubspot/update-object@1", () => {
  const input = { objectType: "deals", objectId: "9", properties: { dealstage: "closedwon" } };

  test("PATCH /crm/v3/objects/deals/9: what it sends and what it answers", async () => {
    const out = await updateObject(input as any, ctx());
    expect(out).toEqual({ object: { id: "9", properties: { dealname: "Big", amount: "100" }, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", archived: false } } as any);
    fits(out, updateObjectContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/crm/v3/objects/deals/9");
    expect(req.body).toEqual({ properties: { dealstage: "closedwon" } });
  });
});

describe("hubspot/archive-object@1", () => {
  const input = { objectType: "contacts", objectId: "42" };

  test("DELETE /crm/v3/objects/contacts/42: what it sends and what it answers", async () => {
    const out = await archiveObject(input as any, ctx());
    expect(out).toEqual({ archived: true } as any);
    fits(out, archiveObjectContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/crm/v3/objects/contacts/42");
  });
});

describe("hubspot/link-objects@1", () => {
  const input = { fromType: "contacts", fromId: "42", toType: "companies", toId: "7" };

  test("PUT /crm/v4/objects/contacts/42/associations/default/companies/7: what it sends and what it answers", async () => {
    const out = await linkObjects(input as any, ctx());
    expect(out).toEqual({ linked: true } as any);
    fits(out, linkObjectsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/crm/v4/objects/contacts/42/associations/default/companies/7");
  });
});

describe("hubspot/add-note@1", () => {
  const input = { body: "Called", linkTo: [ { objectType: "contacts", objectId: "42" } ], at: "2026-12-01T00:00:00Z" };

  test("POST /crm/v3/objects/notes: what it sends and what it answers", async () => {
    const out = await addNote(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "9" } as any);
    fits(out, addNoteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/crm/v3/objects/notes");
    expect(req.body).toEqual({ properties: { hs_note_body: "Called", hs_timestamp: "2026-12-01T00:00:00Z" }, associations: [ { to: { id: "42" }, types: [ { associationCategory: "HUBSPOT_DEFINED", associationTypeId: 16 } ] } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addNote(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addNoteContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("hubspot/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { hubspot: { clientSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"ZMdkZnrceVVp0GPuAzUbUZuHx3J5GUBuaU2iAQuMKUk=","timestamp":"1770000000000","url":"https://example.com/hubspot?x=%2Fa","body":"[{\"eventId\":1,\"subscriptionType\":\"contact.creation\",\"objectId\":42}]"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"events":[{"eventId":1,"subscriptionType":"contact.creation","objectId":42}]} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature, an old one: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
    expect(await code({}, hookCtx({ now: 1770000605000 }))).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("clientSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchObjects, { objectType: "deals", filters: [ { property: "amount", operator: "GT", value: "50" } ], properties: [ "dealname", "amount" ], sortBy: "createdate", descending: true, limit: 10 }, searchObjectsContract, "/crm/v3/objects/deals/search"],
  [getObject, { objectType: "deals", objectId: "9", properties: [ "dealname", "amount" ], associations: [ "contacts" ] }, getObjectContract, "/crm/v3/objects/deals/9"],
  [createObject, { objectType: "tickets", properties: { subject: "Broken", hs_pipeline_stage: "1" }, linkTo: [ { objectType: "contacts", objectId: "42" } ] }, createObjectContract, "/crm/v3/objects/tickets"],
  [updateObject, { objectType: "deals", objectId: "9", properties: { dealstage: "closedwon" } }, updateObjectContract, "/crm/v3/objects/deals/9"],
  [archiveObject, { objectType: "contacts", objectId: "42" }, archiveObjectContract, "/crm/v3/objects/contacts/42"],
  [linkObjects, { fromType: "contacts", fromId: "42", toType: "companies", toId: "7" }, linkObjectsContract, "/crm/v4/objects/contacts/42/associations/default/companies/7"],
  [addNote, { body: "Called", linkTo: [ { objectType: "contacts", objectId: "42" } ], at: "2026-12-01T00:00:00Z" }, addNoteContract, "/crm/v3/objects/notes"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { hubspot: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
