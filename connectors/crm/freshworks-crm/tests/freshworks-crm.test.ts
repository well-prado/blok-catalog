// The freshworks-crm nodes against the fake Freshworks CRM: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertContact from "../nodes/v1/freshworks-crm/upsert-contact/upsert-contact";
import upsertContactContract from "../nodes/v1/freshworks-crm/upsert-contact/upsert-contact.contract.json";
import getContact from "../nodes/v1/freshworks-crm/get-contact/get-contact";
import getContactContract from "../nodes/v1/freshworks-crm/get-contact/get-contact.contract.json";
import search from "../nodes/v1/freshworks-crm/search/search";
import searchContract from "../nodes/v1/freshworks-crm/search/search.contract.json";
import upsertAccount from "../nodes/v1/freshworks-crm/upsert-account/upsert-account";
import upsertAccountContract from "../nodes/v1/freshworks-crm/upsert-account/upsert-account.contract.json";
import createDeal from "../nodes/v1/freshworks-crm/create-deal/create-deal";
import createDealContract from "../nodes/v1/freshworks-crm/create-deal/create-deal.contract.json";
import updateDeal from "../nodes/v1/freshworks-crm/update-deal/update-deal";
import updateDealContract from "../nodes/v1/freshworks-crm/update-deal/update-deal.contract.json";
import getDeal from "../nodes/v1/freshworks-crm/get-deal/get-deal";
import getDealContract from "../nodes/v1/freshworks-crm/get-deal/get-deal.contract.json";
import createNote from "../nodes/v1/freshworks-crm/create-note/create-note";
import createNoteContract from "../nodes/v1/freshworks-crm/create-note/create-note.contract.json";
import createTask from "../nodes/v1/freshworks-crm/create-task/create-task";
import createTaskContract from "../nodes/v1/freshworks-crm/create-task/create-task.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-freshworks-crm-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "freshworks-crm": { ...conn, url: fake.url } },
  ...over,
});

describe("freshworks-crm/upsert-contact@1", () => {
  const input = { email: "jane@example.com", firstName: "Jane", accountId: "3", customFields: { cf_plan: "pro" } };

  test("POST /api/contacts/upsert: what it sends and what it answers", async () => {
    const out = await upsertContact(input as any, ctx());
    expect(out).toEqual({ contact: { contactId: "16000000001", firstName: "Jane", lastName: "Doe", name: "Jane Doe", email: "jane@example.com", mobile: "+1 555 0100", phone: null, jobTitle: "CTO", score: 96, updatedAt: "2026-01-01T00:00:00Z", customFields: { cf_plan: "pro" } }, created: true } as any);
    fits(out, upsertContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/contacts/upsert");
    expect(req.body).toEqual({ unique_identifier: { emails: "jane@example.com" }, contact: { emails: "jane@example.com", first_name: "Jane", sales_accounts: [ { id: "3", is_primary: true } ], custom_field: { cf_plan: "pro" } } });
  });
});

describe("freshworks-crm/get-contact@1", () => {
  const input = { contactId: "16000000001" };

  test("GET /api/contacts/16000000001: what it sends and what it answers", async () => {
    const out = await getContact(input as any, ctx());
    expect(out).toEqual({ contact: { contactId: "16000000001", firstName: "Jane", lastName: "Doe", name: "Jane Doe", email: "jane@example.com", mobile: "+1 555 0100", phone: null, jobTitle: "CTO", score: 96, updatedAt: "2026-01-01T00:00:00Z", customFields: { cf_plan: "pro" } } } as any);
    fits(out, getContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/contacts/16000000001");
  });
});

describe("freshworks-crm/search@1", () => {
  const input = { query: "jane", kinds: [ "contact" ] };

  test("GET /api/search: what it sends and what it answers", async () => {
    const out = await search(input as any, ctx());
    expect(out).toEqual({ results: [ { id: "1", kind: "contact", name: "Jane Doe", email: "jane@example.com" } ] } as any);
    fits(out, searchContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/search");
    expect(Object.fromEntries(req.query)).toEqual({ q: "jane", include: "contact", per_page: "25" });
  });
});

describe("freshworks-crm/upsert-account@1", () => {
  const input = { name: "Acme", city: "Recife" };

  test("POST /api/sales_accounts/upsert: what it sends and what it answers", async () => {
    const out = await upsertAccount(input as any, ctx());
    expect(out).toEqual({ accountId: "3", name: "Acme", created: false } as any);
    fits(out, upsertAccountContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/sales_accounts/upsert");
    expect(req.body).toEqual({ unique_identifier: { name: "Acme" }, sales_account: { name: "Acme", city: "Recife" } });
  });
});

describe("freshworks-crm/create-deal@1", () => {
  const input = { name: "Renewal", amount: 23456, accountId: "3", contactIds: [ "1" ] };

  test("POST /api/deals: what it sends and what it answers", async () => {
    const out = await createDeal(input as any, ctx());
    expect(out).toEqual({ status: "created", deal: { dealId: "7", name: "Renewal", amount: 23456, expectedClose: "2026-02-01", closedAt: null, probability: 50, updatedAt: "2026-01-01T00:00:00Z", customFields: {} } } as any);
    fits(out, createDealContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/deals");
    expect(req.body).toEqual({ deal: { name: "Renewal", amount: 23456, sales_account_id: "3", contacts_added_list: [ "1" ] } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createDeal(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createDealContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("freshworks-crm/update-deal@1", () => {
  const input = { dealId: "7", stageId: "4" };

  test("PUT /api/deals/7: what it sends and what it answers", async () => {
    const out = await updateDeal(input as any, ctx());
    expect(out).toEqual({ deal: { dealId: "7", name: "Renewal", amount: 23456, expectedClose: "2026-02-01", closedAt: null, probability: 50, updatedAt: "2026-01-01T00:00:00Z", customFields: {} } } as any);
    fits(out, updateDealContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/deals/7");
    expect(req.body).toEqual({ deal: { deal_stage_id: "4" } });
  });
});

describe("freshworks-crm/get-deal@1", () => {
  const input = { dealId: "7" };

  test("GET /api/deals/7: what it sends and what it answers", async () => {
    const out = await getDeal(input as any, ctx());
    expect(out).toEqual({ deal: { dealId: "7", name: "Renewal", amount: 23456, expectedClose: "2026-02-01", closedAt: null, probability: 50, updatedAt: "2026-01-01T00:00:00Z", customFields: {} } } as any);
    fits(out, getDealContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/deals/7");
  });
});

describe("freshworks-crm/create-note@1", () => {
  const input = { text: "Called", dealId: "7" };

  test("POST /api/notes: what it sends and what it answers", async () => {
    const out = await createNote(input as any, ctx());
    expect(out).toEqual({ status: "created", noteId: "3" } as any);
    fits(out, createNoteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/notes");
    expect(req.body).toEqual({ note: { description: "Called", targetable_type: "Deal", targetable_id: "7" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createNote(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createNoteContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("freshworks-crm/create-task@1", () => {
  const input = { title: "Call", dueAt: "2026-02-01T12:00:00Z", ownerId: "1", contactId: "1" };

  test("POST /api/tasks: what it sends and what it answers", async () => {
    const out = await createTask(input as any, ctx());
    expect(out).toEqual({ status: "created", taskId: "1" } as any);
    fits(out, createTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/tasks");
    expect(req.body).toEqual({ task: { title: "Call", due_date: "2026-02-01T12:00:00Z", owner_id: "1", targetable_type: "Contact", targetable_id: "1" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createTask(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createTaskContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertContact, { email: "jane@example.com", firstName: "Jane", accountId: "3", customFields: { cf_plan: "pro" } }, upsertContactContract, "/api/contacts/upsert"],
  [getContact, { contactId: "16000000001" }, getContactContract, "/api/contacts/16000000001"],
  [search, { query: "jane", kinds: [ "contact" ] }, searchContract, "/api/search"],
  [upsertAccount, { name: "Acme", city: "Recife" }, upsertAccountContract, "/api/sales_accounts/upsert"],
  [createDeal, { name: "Renewal", amount: 23456, accountId: "3", contactIds: [ "1" ] }, createDealContract, "/api/deals"],
  [updateDeal, { dealId: "7", stageId: "4" }, updateDealContract, "/api/deals/7"],
  [getDeal, { dealId: "7" }, getDealContract, "/api/deals/7"],
  [createNote, { text: "Called", dealId: "7" }, createNoteContract, "/api/notes"],
  [createTask, { title: "Call", dueAt: "2026-02-01T12:00:00Z", ownerId: "1", contactId: "1" }, createTaskContract, "/api/tasks"],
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
    const e: any = await run(input, ctx({ connections: { "freshworks-crm": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
