// The lemlist nodes against the fake lemlist: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import addLead from "../nodes/v1/lemlist/add-lead/add-lead";
import addLeadContract from "../nodes/v1/lemlist/add-lead/add-lead.contract.json";
import findLead from "../nodes/v1/lemlist/find-lead/find-lead";
import findLeadContract from "../nodes/v1/lemlist/find-lead/find-lead.contract.json";
import listCampaigns from "../nodes/v1/lemlist/list-campaigns/list-campaigns";
import listCampaignsContract from "../nodes/v1/lemlist/list-campaigns/list-campaigns.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-lemlist-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { lemlist: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("lemlist/add-lead@1", () => {
  const input = { campaignId: "cam_1", email: "ada@example.com", firstName: "Ada", variables: { product: "BLOK" } };

  test("POST /campaigns/cam_1/leads/: what it sends and what it answers", async () => {
    const out = await addLead(input as any, ctx());
    expect(out).toEqual({ id: "lea_1", contactId: "ctc_1", campaignName: "Launch" } as any);
    fits(out, addLeadContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/campaigns/cam_1/leads/");
    expect(req.body).toEqual({ product: "BLOK", email: "ada@example.com", firstName: "Ada" });
  });
});

describe("lemlist/find-lead@1", () => {
  const input = { email: "ada@example.com" };

  test("GET /leads/ada%40example.com: what it sends and what it answers", async () => {
    const out = await findLead(input as any, ctx());
    expect(out).toEqual({ leads: [ { id: "lea_1", state: "emailsSent", leadStatus: "running", paused: false, campaignId: "cam_1", campaignName: "Launch" } ] } as any);
    fits(out, findLeadContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/leads/ada%40example.com");
    expect(Object.fromEntries(req.query)).toEqual({ version: "v2" });
  });
});

describe("lemlist/list-campaigns@1", () => {
  const input = { state: "running" };

  test("GET /campaigns: what it sends and what it answers", async () => {
    const out = await listCampaigns(input as any, ctx());
    expect(out).toEqual({ campaigns: [ { id: "cam_1", name: "Launch", state: "running", createdAt: "2026-12-01T00:00:00Z" } ] } as any);
    fits(out, listCampaignsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/campaigns");
    expect(Object.fromEntries(req.query)).toEqual({ version: "v2", status: "running", limit: "100" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [addLead, { campaignId: "cam_1", email: "ada@example.com", firstName: "Ada", variables: { product: "BLOK" } }, addLeadContract, "/campaigns/cam_1/leads/"],
  [findLead, { email: "ada@example.com" }, findLeadContract, "/leads/ada%40example.com"],
  [listCampaigns, { state: "running" }, listCampaignsContract, "/campaigns"],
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
    const e: any = await run(input, ctx({ connections: { lemlist: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
