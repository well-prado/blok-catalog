// The instantly nodes against the fake Instantly: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import addLeads from "../nodes/v1/instantly/add-leads/add-leads";
import addLeadsContract from "../nodes/v1/instantly/add-leads/add-leads.contract.json";
import listLeads from "../nodes/v1/instantly/list-leads/list-leads";
import listLeadsContract from "../nodes/v1/instantly/list-leads/list-leads.contract.json";
import updateLead from "../nodes/v1/instantly/update-lead/update-lead";
import updateLeadContract from "../nodes/v1/instantly/update-lead/update-lead.contract.json";
import deleteLead from "../nodes/v1/instantly/delete-lead/delete-lead";
import deleteLeadContract from "../nodes/v1/instantly/delete-lead/delete-lead.contract.json";
import listCampaigns from "../nodes/v1/instantly/list-campaigns/list-campaigns";
import listCampaignsContract from "../nodes/v1/instantly/list-campaigns/list-campaigns.contract.json";
import setCampaign from "../nodes/v1/instantly/set-campaign/set-campaign";
import setCampaignContract from "../nodes/v1/instantly/set-campaign/set-campaign.contract.json";
import getCampaignNumbers from "../nodes/v1/instantly/get-campaign-numbers/get-campaign-numbers";
import getCampaignNumbersContract from "../nodes/v1/instantly/get-campaign-numbers/get-campaign-numbers.contract.json";
import listEmails from "../nodes/v1/instantly/list-emails/list-emails";
import listEmailsContract from "../nodes/v1/instantly/list-emails/list-emails.contract.json";
import replyEmail from "../nodes/v1/instantly/reply-email/reply-email";
import replyEmailContract from "../nodes/v1/instantly/reply-email/reply-email.contract.json";
import verifyEmail from "../nodes/v1/instantly/verify-email/verify-email";
import verifyEmailContract from "../nodes/v1/instantly/verify-email/verify-email.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-instantly-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { instantly: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("instantly/add-leads@1", () => {
  const input = { campaignId: "cp1", leads: [ { email: "ana@example.com", firstName: "Ana", variables: { city: "Campinas" } } ] };

  test("POST /api/v2/leads/add: what it sends and what it answers", async () => {
    const out = await addLeads(input as any, ctx());
    expect(out).toEqual({ added: [ { id: "l1", email: "ana@example.com" } ], duplicated: 0, blocked: 0, invalid: 0, skipped: 0 } as any);
    fits(out, addLeadsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/leads/add");
    expect(req.body).toEqual({ campaign_id: "cp1", idempotency_key: "run_1:step", leads: [ { email: "ana@example.com", first_name: "Ana", custom_variables: { city: "Campinas" } } ] });
  });
});

describe("instantly/list-leads@1", () => {
  const input = { campaignId: "cp1", limit: 1 };

  test("POST /api/v2/leads/list: what it sends and what it answers", async () => {
    const out = await listLeads(input as any, ctx());
    expect(out).toEqual({ leads: [ { id: "l1", email: "ana@example.com", firstName: "Ana", lastName: "Silva", company: "Loja", campaignId: "cp1", status: "active", interest: null, opens: 2, replies: 1, clicks: 0 } ], next: "l1" } as any);
    fits(out, listLeadsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/leads/list");
    expect(req.body).toEqual({ campaign: "cp1", limit: 1 });
  });
});

describe("instantly/update-lead@1", () => {
  const input = { leadId: "l1", interest: 1 };

  test("PATCH /api/v2/leads/l1: what it sends and what it answers", async () => {
    const out = await updateLead(input as any, ctx());
    expect(out).toEqual({ lead: { id: "l1", email: "ana@example.com", firstName: "Ana", lastName: "Silva", company: "Loja", campaignId: "cp1", status: "active", interest: 1, opens: 2, replies: 1, clicks: 0 } } as any);
    fits(out, updateLeadContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/api/v2/leads/l1");
    expect(req.body).toEqual({ lt_interest_status: 1 });
  });
});

describe("instantly/delete-lead@1", () => {
  const input = { leadId: "l1" };

  test("DELETE /api/v2/leads/l1: what it sends and what it answers", async () => {
    const out = await deleteLead(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteLeadContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/api/v2/leads/l1");
  });
});

describe("instantly/list-campaigns@1", () => {
  const input = { search: "Novos" };

  test("GET /api/v2/campaigns: what it sends and what it answers", async () => {
    const out = await listCampaigns(input as any, ctx());
    expect(out).toEqual({ campaigns: [ { id: "cp1", name: "Novos", state: "active" } ], next: null } as any);
    fits(out, listCampaignsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/campaigns");
    expect(Object.fromEntries(req.query)).toEqual({ search: "Novos" });
  });
});

describe("instantly/set-campaign@1", () => {
  const input = { campaignId: "cp1", running: false };

  test("POST /api/v2/campaigns/cp1/pause: what it sends and what it answers", async () => {
    const out = await setCampaign(input as any, ctx());
    expect(out).toEqual({ state: "paused" } as any);
    fits(out, setCampaignContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/campaigns/cp1/pause");
  });

  test("starts it too", async () => {
    expect(await setCampaign({ campaignId: "cp1", running: true }, ctx())).toEqual({ state: "active" });
  });
});

describe("instantly/get-campaign-numbers@1", () => {
  const input = { campaignId: "cp1", from: "2026-01-01" };

  test("GET /api/v2/campaigns/analytics: what it sends and what it answers", async () => {
    const out = await getCampaignNumbers(input as any, ctx());
    expect(out).toEqual({ campaigns: [ { id: "cp1", name: "Novos", leads: 9, contacted: 8, sent: 20, opened: 5, replied: 2, clicked: 1, bounced: 0, unsubscribed: 1 } ] } as any);
    fits(out, getCampaignNumbersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/campaigns/analytics");
    expect(Object.fromEntries(req.query)).toEqual({ id: "cp1", start_date: "2026-01-01" });
  });
});

describe("instantly/list-emails@1", () => {
  const input = { type: "received", unread: true };

  test("GET /api/v2/emails: what it sends and what it answers", async () => {
    const out = await listEmails(input as any, ctx());
    expect(out).toEqual({ emails: [ { id: "e1", threadId: "th1", subject: "Re: Oi", from: "ana@example.com", to: "eu@loja.com", text: "Quero", html: null, leadEmail: "ana@example.com", campaignId: "cp1", mailbox: "eu@loja.com", at: "2026-02-02T02:40:00.000Z" } ], next: null } as any);
    fits(out, listEmailsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/emails");
    expect(Object.fromEntries(req.query)).toEqual({ email_type: "received", is_unread: "true" });
  });
});

describe("instantly/reply-email@1", () => {
  const input = { emailId: "e1", mailbox: "eu@loja.com", subject: "Re: Oi", html: "Olá<br/>" };

  test("POST /api/v2/emails/reply: what it sends and what it answers", async () => {
    const out = await replyEmail(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "e2" } as any);
    fits(out, replyEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/emails/reply");
    expect(req.body).toEqual({ reply_to_uuid: "e1", eaccount: "eu@loja.com", subject: "Re: Oi", body: { html: "Olá<br/>" } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await replyEmail(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, replyEmailContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("instantly/verify-email@1", () => {
  const input = { email: "ana@example.com" };

  test("POST /api/v2/email-verification: what it sends and what it answers", async () => {
    const out = await verifyEmail(input as any, ctx());
    expect(out).toEqual({ state: "pending", catchAll: null } as any);
    fits(out, verifyEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/email-verification");
    expect(req.body).toEqual({ email: "ana@example.com" });
  });

  test("reads the result later", async () => {
    expect(await verifyEmail({ email: "ana@example.com", check: true }, ctx())).toEqual({ state: "verified", catchAll: false });
    expect(fake.requests.map((r) => r.method)).toEqual(["GET"]);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [addLeads, { campaignId: "cp1", leads: [ { email: "ana@example.com", firstName: "Ana", variables: { city: "Campinas" } } ] }, addLeadsContract, "/api/v2/leads/add"],
  [listLeads, { campaignId: "cp1", limit: 1 }, listLeadsContract, "/api/v2/leads/list"],
  [updateLead, { leadId: "l1", interest: 1 }, updateLeadContract, "/api/v2/leads/l1"],
  [deleteLead, { leadId: "l1" }, deleteLeadContract, "/api/v2/leads/l1"],
  [listCampaigns, { search: "Novos" }, listCampaignsContract, "/api/v2/campaigns"],
  [setCampaign, { campaignId: "cp1", running: false }, setCampaignContract, "/api/v2/campaigns/cp1/pause"],
  [getCampaignNumbers, { campaignId: "cp1", from: "2026-01-01" }, getCampaignNumbersContract, "/api/v2/campaigns/analytics"],
  [listEmails, { type: "received", unread: true }, listEmailsContract, "/api/v2/emails"],
  [replyEmail, { emailId: "e1", mailbox: "eu@loja.com", subject: "Re: Oi", html: "Olá<br/>" }, replyEmailContract, "/api/v2/emails/reply"],
  [verifyEmail, { email: "ana@example.com" }, verifyEmailContract, "/api/v2/email-verification"],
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
    const e: any = await run(input, ctx({ connections: { instantly: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
