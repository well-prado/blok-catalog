// The pipedrive nodes against the fake Pipedrive: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/deals";
import search from "../nodes/v1/pipedrive/search/search";
import searchContract from "../nodes/v1/pipedrive/search/search.contract.json";
import listDeals from "../nodes/v1/pipedrive/list-deals/list-deals";
import listDealsContract from "../nodes/v1/pipedrive/list-deals/list-deals.contract.json";
import getDeal from "../nodes/v1/pipedrive/get-deal/get-deal";
import getDealContract from "../nodes/v1/pipedrive/get-deal/get-deal.contract.json";
import updateDeal from "../nodes/v1/pipedrive/update-deal/update-deal";
import updateDealContract from "../nodes/v1/pipedrive/update-deal/update-deal.contract.json";
import createOrganization from "../nodes/v1/pipedrive/create-organization/create-organization";
import createOrganizationContract from "../nodes/v1/pipedrive/create-organization/create-organization.contract.json";
import createActivity from "../nodes/v1/pipedrive/create-activity/create-activity";
import createActivityContract from "../nodes/v1/pipedrive/create-activity/create-activity.contract.json";
import completeActivity from "../nodes/v1/pipedrive/complete-activity/complete-activity";
import completeActivityContract from "../nodes/v1/pipedrive/complete-activity/complete-activity.contract.json";
import listActivities from "../nodes/v1/pipedrive/list-activities/list-activities";
import listActivitiesContract from "../nodes/v1/pipedrive/list-activities/list-activities.contract.json";
import addNote from "../nodes/v1/pipedrive/add-note/add-note";
import addNoteContract from "../nodes/v1/pipedrive/add-note/add-note.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiToken: "fake-pipedrive-apitoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { pipedrive: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("pipedrive/search@1", () => {
  const input = { term: "ana", types: [ "person", "deal" ] };

  test("GET /api/v2/itemSearch: what it sends and what it answers", async () => {
    const out = await search(input as any, ctx());
    expect(out).toEqual({ items: [ { id: 1, type: "person", name: "Ana", score: 1, item: { id: 1, type: "person", name: "Ana" } } ], cursor: null } as any);
    fits(out, searchContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/itemSearch");
    expect(Object.fromEntries(req.query)).toEqual({ term: "ana", item_types: "person,deal", limit: "50" });
  });
});

describe("pipedrive/list-deals@1", () => {
  const input = { status: [ "open" ], stageId: 2 };

  test("GET /api/v2/deals: what it sends and what it answers", async () => {
    const out = await listDeals(input as any, ctx());
    expect(out).toEqual({ deals: [ { dealId: 7, title: "Site", status: "open", value: 5000, currency: "BRL", personId: 1, orgId: null, pipelineId: 1, stageId: 2, ownerId: 9, addTime: "2026-12-01T00:00:00Z", updateTime: null, customFields: {} } ], cursor: "abc" } as any);
    fits(out, listDealsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/deals");
    expect(Object.fromEntries(req.query)).toEqual({ status: "open", stage_id: "2", limit: "100" });
  });
});

describe("pipedrive/get-deal@1", () => {
  const input = { dealId: 7 };

  test("GET /api/v2/deals/7: what it sends and what it answers", async () => {
    const out = await getDeal(input as any, ctx());
    expect(out).toEqual({ dealId: 7, title: "Site", status: "open", value: 5000, currency: "BRL", personId: 1, orgId: null, pipelineId: 1, stageId: 2, ownerId: 9, addTime: "2026-12-01T00:00:00Z", updateTime: null, customFields: {} } as any);
    fits(out, getDealContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/deals/7");
  });
});

describe("pipedrive/update-deal@1", () => {
  const input = { dealId: 7, status: "won" };

  test("PATCH /api/v2/deals/7: what it sends and what it answers", async () => {
    const out = await updateDeal(input as any, ctx());
    expect(out).toEqual({ dealId: 7, title: "Site", status: "open", value: 5000, currency: "BRL", personId: 1, orgId: null, pipelineId: 1, stageId: 2, ownerId: 9, addTime: "2026-12-01T00:00:00Z", updateTime: null, customFields: {} } as any);
    fits(out, updateDealContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/api/v2/deals/7");
    expect(req.body).toEqual({ status: "won" });
  });
});

describe("pipedrive/create-organization@1", () => {
  const input = { name: "Blok", address: "Av. Paulista, 1000" };

  test("POST /api/v2/organizations: what it sends and what it answers", async () => {
    const out = await createOrganization(input as any, ctx());
    expect(out).toEqual({ status: "created", orgId: 5 } as any);
    fits(out, createOrganizationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/organizations");
    expect(req.body).toEqual({ name: "Blok", address: { value: "Av. Paulista, 1000" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createOrganization(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createOrganizationContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("pipedrive/create-activity@1", () => {
  const input = { subject: "Call Ana", type: "call", dueDate: "2027-01-10", dealId: 7, personId: 1 };

  test("POST /api/v2/activities: what it sends and what it answers", async () => {
    const out = await createActivity(input as any, ctx());
    expect(out).toEqual({ status: "created", activityId: 3 } as any);
    fits(out, createActivityContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/activities");
    expect(req.body).toEqual({ subject: "Call Ana", type: "call", due_date: "2027-01-10", deal_id: 7, participants: [ { person_id: 1, primary: true } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createActivity(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createActivityContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("pipedrive/complete-activity@1", () => {
  const input = { activityId: 3 };

  test("PATCH /api/v2/activities/3: what it sends and what it answers", async () => {
    const out = await completeActivity(input as any, ctx());
    expect(out).toEqual({ activityId: 3, subject: "Call Ana", type: "call", done: false, dueDate: "2027-01-10", dueTime: "15:00:00", dealId: 7, personId: 1, orgId: null, ownerId: 9, note: null } as any);
    fits(out, completeActivityContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/api/v2/activities/3");
    expect(req.body).toEqual({ done: true });
  });
});

describe("pipedrive/list-activities@1", () => {
  const input = { done: false, ownerId: 9 };

  test("GET /api/v2/activities: what it sends and what it answers", async () => {
    const out = await listActivities(input as any, ctx());
    expect(out).toEqual({ activities: [ { activityId: 3, subject: "Call Ana", type: "call", done: false, dueDate: "2027-01-10", dueTime: "15:00:00", dealId: 7, personId: 1, orgId: null, ownerId: 9, note: null } ], cursor: null } as any);
    fits(out, listActivitiesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/activities");
    expect(Object.fromEntries(req.query)).toEqual({ done: "false", owner_id: "9", sort_by: "due_date", limit: "100" });
  });
});

describe("pipedrive/add-note@1", () => {
  const input = { content: "Wants a demo", dealId: 7, pinned: true };

  test("POST /api/v1/notes: what it sends and what it answers", async () => {
    const out = await addNote(input as any, ctx());
    expect(out).toEqual({ status: "created", noteId: 11 } as any);
    fits(out, addNoteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/notes");
    expect(req.body).toEqual({ content: "Wants a demo", deal_id: 7, pinned_to_deal_flag: 1 });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addNote(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addNoteContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [search, { term: "ana", types: [ "person", "deal" ] }, searchContract, "/api/v2/itemSearch"],
  [listDeals, { status: [ "open" ], stageId: 2 }, listDealsContract, "/api/v2/deals"],
  [getDeal, { dealId: 7 }, getDealContract, "/api/v2/deals/7"],
  [updateDeal, { dealId: 7, status: "won" }, updateDealContract, "/api/v2/deals/7"],
  [createOrganization, { name: "Blok", address: "Av. Paulista, 1000" }, createOrganizationContract, "/api/v2/organizations"],
  [createActivity, { subject: "Call Ana", type: "call", dueDate: "2027-01-10", dealId: 7, personId: 1 }, createActivityContract, "/api/v2/activities"],
  [completeActivity, { activityId: 3 }, completeActivityContract, "/api/v2/activities/3"],
  [listActivities, { done: false, ownerId: 9 }, listActivitiesContract, "/api/v2/activities"],
  [addNote, { content: "Wants a demo", dealId: 7, pinned: true }, addNoteContract, "/api/v1/notes"],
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
    const e: any = await run(input, ctx({ connections: { pipedrive: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
