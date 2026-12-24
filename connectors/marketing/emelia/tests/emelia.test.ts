// The emelia nodes against the fake Emelia: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listLists from "../nodes/v1/emelia/list-lists/list-lists";
import listListsContract from "../nodes/v1/emelia/list-lists/list-lists.contract.json";
import addContact from "../nodes/v1/emelia/add-contact/add-contact";
import addContactContract from "../nodes/v1/emelia/add-contact/add-contact.contract.json";
import listContacts from "../nodes/v1/emelia/list-contacts/list-contacts";
import listContactsContract from "../nodes/v1/emelia/list-contacts/list-contacts.contract.json";
import listCampaigns from "../nodes/v1/emelia/list-campaigns/list-campaigns";
import listCampaignsContract from "../nodes/v1/emelia/list-campaigns/list-campaigns.contract.json";
import addToCampaign from "../nodes/v1/emelia/add-to-campaign/add-to-campaign";
import addToCampaignContract from "../nodes/v1/emelia/add-to-campaign/add-to-campaign.contract.json";
import startCampaign from "../nodes/v1/emelia/start-campaign/start-campaign";
import startCampaignContract from "../nodes/v1/emelia/start-campaign/start-campaign.contract.json";
import pauseCampaign from "../nodes/v1/emelia/pause-campaign/pause-campaign";
import pauseCampaignContract from "../nodes/v1/emelia/pause-campaign/pause-campaign.contract.json";
import getCampaignStats from "../nodes/v1/emelia/get-campaign-stats/get-campaign-stats";
import getCampaignStatsContract from "../nodes/v1/emelia/get-campaign-stats/get-campaign-stats.contract.json";
import findEmail from "../nodes/v1/emelia/find-email/find-email";
import findEmailContract from "../nodes/v1/emelia/find-email/find-email.contract.json";
import verifyEmail from "../nodes/v1/emelia/verify-email/verify-email";
import verifyEmailContract from "../nodes/v1/emelia/verify-email/verify-email.contract.json";
import getEmail from "../nodes/v1/emelia/get-email/get-email";
import getEmailContract from "../nodes/v1/emelia/get-email/get-email.contract.json";
import getVerification from "../nodes/v1/emelia/get-verification/get-verification";
import getVerificationContract from "../nodes/v1/emelia/get-verification/get-verification.contract.json";
import blockEmail from "../nodes/v1/emelia/block-email/block-email";
import blockEmailContract from "../nodes/v1/emelia/block-email/block-email.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-emelia-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { emelia: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("emelia/list-lists@1", () => {
  const input = { search: "CTOs" };

  test("GET /lists/list: what it sends and what it answers", async () => {
    const out = await listLists(input as any, ctx());
    expect(out).toEqual({ lists: [ { listId: "66f1c0ffee5a7d3b2c4e8a10", name: "CTOs", contacts: 10, emails: 8 } ], total: 1 } as any);
    fits(out, listListsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/lists/list");
    expect(Object.fromEntries(req.query)).toEqual({ page: "1", limit: "50", search: "CTOs" });
  });
});

describe("emelia/add-contact@1", () => {
  const input = { listId: "66f1c0ffee5a7d3b2c4e8a10", email: "ana@example.com", company: "Acme", fields: { plan: "pro" } };

  test("POST /lists/list/66f1c0ffee5a7d3b2c4e8a10/contacts: what it sends and what it answers", async () => {
    const out = await addContact(input as any, ctx());
    expect(out).toEqual({ leadId: "l1", updated: false } as any);
    fits(out, addContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/lists/list/66f1c0ffee5a7d3b2c4e8a10/contacts");
    expect(Object.fromEntries(req.query)).toEqual({ updateIfExists: "true" });
    expect(req.body).toEqual({ plan: "pro", email: "ana@example.com", companyName: "Acme" });
  });
});

describe("emelia/list-contacts@1", () => {
  const input = { listId: "66f1c0ffee5a7d3b2c4e8a10", email: "ana@example.com" };

  test("GET /lists/list/66f1c0ffee5a7d3b2c4e8a10/rows: what it sends and what it answers", async () => {
    const out = await listContacts(input as any, ctx());
    expect(out).toEqual({ contacts: [ { leadId: "l1", firstName: "Ana", lastName: null, email: "ana@example.com", phone: null, linkedinUrl: null, jobTitle: null, company: "Acme", contactStatus: null } ], total: 1 } as any);
    fits(out, listContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/lists/list/66f1c0ffee5a7d3b2c4e8a10/rows");
    expect(Object.fromEntries(req.query)).toEqual({ email: "ana@example.com", page: "1", pageSize: "50" });
  });
});

describe("emelia/list-campaigns@1", () => {
  const input = {};

  test("GET /advanced/campaigns: what it sends and what it answers", async () => {
    const out = await listCampaigns(input as any, ctx());
    expect(out).toEqual({ campaigns: [ { campaignId: "66f1c0ffee5a7d3b2c4e8a10", name: "Q4", campaignStatus: "RUNNING", createdAt: "2026-10-01T08:00:00.000Z" } ] } as any);
    fits(out, listCampaignsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/advanced/campaigns");
  });
});

describe("emelia/add-to-campaign@1", () => {
  const input = { campaignId: "66f1c0ffee5a7d3b2c4e8a10", email: "ana@example.com" };

  test("POST /advanced/campaign/contacts: what it sends and what it answers", async () => {
    const out = await addToCampaign(input as any, ctx());
    expect(out).toEqual({ status: "added", contactId: "k1" } as any);
    fits(out, addToCampaignContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/advanced/campaign/contacts");
    expect(req.body).toEqual({ id: "66f1c0ffee5a7d3b2c4e8a10", contact: { email: "ana@example.com" } });
  });

  test("a step that has started before sends nothing: maybe_added", async () => {
    const out = await addToCampaign(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_added");
    fits(out, addToCampaignContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test.each([["CAMPAIGN_NOT_FOUND", "not_found"], ["SUBSCRIPTION_REQUIRED", "forbidden"], ["CAMPAIGN_ALREADY_RUNNING", "conflict"], ["INVALID_PARAMETERS", "invalid_input"]])("HTTP 400 with %s: %s", async (code, common) => {
    fake.script({ path: "/advanced/campaign/contacts", status: 400, body: { error: "the reason given", code } });
    expect((await failure(addToCampaign(input as any, ctx()), addToCampaignContract, conn)).code).toBe(common);
  });
});

describe("emelia/start-campaign@1", () => {
  const input = { campaignId: "66f1c0ffee5a7d3b2c4e8a10" };

  test("POST /advanced/campaigns/66f1c0ffee5a7d3b2c4e8a10/start: what it sends and what it answers", async () => {
    const out = await startCampaign(input as any, ctx());
    expect(out).toEqual({ status: "running" } as any);
    fits(out, startCampaignContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/advanced/campaigns/66f1c0ffee5a7d3b2c4e8a10/start");
  });
});

describe("emelia/pause-campaign@1", () => {
  const input = { campaignId: "66f1c0ffee5a7d3b2c4e8a10" };

  test("POST /advanced/campaigns/66f1c0ffee5a7d3b2c4e8a10/pause: what it sends and what it answers", async () => {
    const out = await pauseCampaign(input as any, ctx());
    expect(out).toEqual({ status: "paused" } as any);
    fits(out, pauseCampaignContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/advanced/campaigns/66f1c0ffee5a7d3b2c4e8a10/pause");
  });
});

describe("emelia/get-campaign-stats@1", () => {
  const input = { campaignId: "66f1c0ffee5a7d3b2c4e8a10" };

  test("GET /stats/advanced: what it sends and what it answers", async () => {
    const out = await getCampaignStats(input as any, ctx());
    expect(out).toEqual({ contacts: 250, contacted: 240, sent: 240, opened: 96, clicked: 21, replied: 18, bounced: 3, unsubscribed: 2, invited: 100, accepted: 41 } as any);
    fits(out, getCampaignStatsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/stats/advanced");
    expect(Object.fromEntries(req.query)).toEqual({ campaignId: "66f1c0ffee5a7d3b2c4e8a10" });
  });
});

describe("emelia/find-email@1", () => {
  const input = { name: "John Doe", company: "Acme", country: "France" };

  test("POST /tools/find/email: what it sends and what it answers", async () => {
    const out = await findEmail(input as any, ctx());
    expect(out).toEqual({ status: "started", jobId: "j1" } as any);
    fits(out, findEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/tools/find/email");
    expect(req.body).toEqual({ fullname: "John Doe", companyName: "Acme", country: "France" });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await findEmail(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, findEmailContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("emelia/verify-email@1", () => {
  const input = { email: "john@acme.com" };

  test("POST /tools/verify/email: what it sends and what it answers", async () => {
    const out = await verifyEmail(input as any, ctx());
    expect(out).toEqual({ status: "started", jobId: "j2" } as any);
    fits(out, verifyEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/tools/verify/email");
    expect(req.body).toEqual({ email: "john@acme.com" });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await verifyEmail(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, verifyEmailContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("emelia/get-email@1", () => {
  const input = { jobId: "j1" };

  test("GET /tools/find/email/j1: what it sends and what it answers", async () => {
    const out = await getEmail(input as any, ctx());
    expect(out).toEqual({ state: "done", email: "john@acme.com", qualification: "valid" } as any);
    fits(out, getEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/tools/find/email/j1");
  });
});

describe("emelia/get-verification@1", () => {
  const input = { jobId: "j1" };

  test("GET /tools/verify/email/j1: what it sends and what it answers", async () => {
    const out = await getVerification(input as any, ctx());
    expect(out).toEqual({ state: "done", email: "john@acme.com", qualification: "valid" } as any);
    fits(out, getVerificationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/tools/verify/email/j1");
  });
});

describe("emelia/block-email@1", () => {
  const input = { email: "example.com" };

  test("POST /emails/blacklists/contact: what it sends and what it answers", async () => {
    const out = await blockEmail(input as any, ctx());
    expect(out).toEqual({ status: "blocked" } as any);
    fits(out, blockEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/emails/blacklists/contact");
    expect(req.body).toEqual({ email: "example.com" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listLists, { search: "CTOs" }, listListsContract, "/lists/list"],
  [addContact, { listId: "66f1c0ffee5a7d3b2c4e8a10", email: "ana@example.com", company: "Acme", fields: { plan: "pro" } }, addContactContract, "/lists/list/66f1c0ffee5a7d3b2c4e8a10/contacts"],
  [listContacts, { listId: "66f1c0ffee5a7d3b2c4e8a10", email: "ana@example.com" }, listContactsContract, "/lists/list/66f1c0ffee5a7d3b2c4e8a10/rows"],
  [listCampaigns, {}, listCampaignsContract, "/advanced/campaigns"],
  [addToCampaign, { campaignId: "66f1c0ffee5a7d3b2c4e8a10", email: "ana@example.com" }, addToCampaignContract, "/advanced/campaign/contacts"],
  [startCampaign, { campaignId: "66f1c0ffee5a7d3b2c4e8a10" }, startCampaignContract, "/advanced/campaigns/66f1c0ffee5a7d3b2c4e8a10/start"],
  [pauseCampaign, { campaignId: "66f1c0ffee5a7d3b2c4e8a10" }, pauseCampaignContract, "/advanced/campaigns/66f1c0ffee5a7d3b2c4e8a10/pause"],
  [getCampaignStats, { campaignId: "66f1c0ffee5a7d3b2c4e8a10" }, getCampaignStatsContract, "/stats/advanced"],
  [findEmail, { name: "John Doe", company: "Acme", country: "France" }, findEmailContract, "/tools/find/email"],
  [verifyEmail, { email: "john@acme.com" }, verifyEmailContract, "/tools/verify/email"],
  [getEmail, { jobId: "j1" }, getEmailContract, "/tools/find/email/j1"],
  [getVerification, { jobId: "j1" }, getVerificationContract, "/tools/verify/email/j1"],
  [blockEmail, { email: "example.com" }, blockEmailContract, "/emails/blacklists/contact"],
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
    const e: any = await run(input, ctx({ connections: { emelia: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
