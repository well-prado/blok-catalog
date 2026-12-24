// The mailchimp nodes against the fake Mailchimp: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/campaigns";
import removeMember from "../nodes/v1/mailchimp/remove-member/remove-member";
import removeMemberContract from "../nodes/v1/mailchimp/remove-member/remove-member.contract.json";
import listAudiences from "../nodes/v1/mailchimp/list-audiences/list-audiences";
import listAudiencesContract from "../nodes/v1/mailchimp/list-audiences/list-audiences.contract.json";
import createCampaign from "../nodes/v1/mailchimp/create-campaign/create-campaign";
import createCampaignContract from "../nodes/v1/mailchimp/create-campaign/create-campaign.contract.json";
import sendCampaign from "../nodes/v1/mailchimp/send-campaign/send-campaign";
import sendCampaignContract from "../nodes/v1/mailchimp/send-campaign/send-campaign.contract.json";
import getReport from "../nodes/v1/mailchimp/get-report/get-report";
import getReportContract from "../nodes/v1/mailchimp/get-report/get-report.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-apikey-us21" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { mailchimp: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("mailchimp/remove-member@1", () => {
  const input = { listId: "l1", email: "ana@example.com" };

  test("DELETE /3.0/lists/l1/members/cdb9d6a1dddc375a09cc83e3001598dc: what it sends and what it answers", async () => {
    const out = await removeMember(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, removeMemberContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/3.0/lists/l1/members/cdb9d6a1dddc375a09cc83e3001598dc");
  });

  test("already gone: no error", async () => {
    expect(await removeMember({ listId: "l1", email: "bia@example.com" }, ctx())).toEqual({ deleted: false });
  });
});

describe("mailchimp/list-audiences@1", () => {
  const input = {};

  test("GET /3.0/lists: what it sends and what it answers", async () => {
    const out = await listAudiences(input as any, ctx());
    expect(out).toEqual({ audiences: [ { listId: "l1", name: "News", members: 10, unsubscribed: 1 } ] } as any);
    fits(out, listAudiencesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/3.0/lists");
    expect(Object.fromEntries(req.query)).toEqual({ count: "1000", fields: "lists.id,lists.name,lists.stats" });
  });
});

describe("mailchimp/create-campaign@1", () => {
  const input = { listId: "l1", subject: "News", fromName: "Blok", replyTo: "hi@example.com", html: "<p>Hi</p>" };

  test("PUT /3.0/campaigns/k1/content: what it sends and what it answers", async () => {
    const out = await createCampaign(input as any, ctx());
    expect(out).toEqual({ status: "created", campaignId: "k1", archiveUrl: "https://mailchi.mp/x" } as any);
    fits(out, createCampaignContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/3.0/campaigns/k1/content");
    expect(req.body).toEqual({ html: "<p>Hi</p>" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createCampaign(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createCampaignContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("its audience and its sender", async () => {
    await createCampaign(input, ctx());
    expect(fake.requests[0]!.body).toEqual({ type: "regular", recipients: { list_id: "l1" }, settings: { subject_line: "News", title: "News", from_name: "Blok", reply_to: "hi@example.com" } });
  });
});

describe("mailchimp/send-campaign@1", () => {
  const input = { campaignId: "k1" };

  test("POST /3.0/campaigns/k1/actions/send: what it sends and what it answers", async () => {
    const out = await sendCampaign(input as any, ctx());
    expect(out).toEqual({ status: "sent" } as any);
    fits(out, sendCampaignContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/3.0/campaigns/k1/actions/send");
  });
});

describe("mailchimp/get-report@1", () => {
  const input = { campaignId: "k1" };

  test("GET /3.0/reports/k1: what it sends and what it answers", async () => {
    const out = await getReport(input as any, ctx());
    expect(out).toEqual({ sent: 100, opens: 40, openRate: 0.4, clicks: 10, clickRate: 0.1, unsubscribed: 1, bounces: 3, abuseReports: 0, sentAt: "2026-12-01T00:00:00Z" } as any);
    fits(out, getReportContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/3.0/reports/k1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [removeMember, { listId: "l1", email: "ana@example.com" }, removeMemberContract, "/3.0/lists/l1/members/cdb9d6a1dddc375a09cc83e3001598dc"],
  [listAudiences, {}, listAudiencesContract, "/3.0/lists"],
  [createCampaign, { listId: "l1", subject: "News", fromName: "Blok", replyTo: "hi@example.com", html: "<p>Hi</p>" }, createCampaignContract, "/3.0/campaigns"],
  [sendCampaign, { campaignId: "k1" }, sendCampaignContract, "/3.0/campaigns/k1/actions/send"],
  [getReport, { campaignId: "k1" }, getReportContract, "/3.0/reports/k1"],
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
    if (status === 404 && ["mailchimp/remove-member@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { mailchimp: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
