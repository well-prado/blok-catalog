// The getresponse nodes against the fake GetResponse: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import addContact from "../nodes/v1/getresponse/add-contact/add-contact";
import addContactContract from "../nodes/v1/getresponse/add-contact/add-contact.contract.json";
import findContacts from "../nodes/v1/getresponse/find-contacts/find-contacts";
import findContactsContract from "../nodes/v1/getresponse/find-contacts/find-contacts.contract.json";
import listCampaigns from "../nodes/v1/getresponse/list-campaigns/list-campaigns";
import listCampaignsContract from "../nodes/v1/getresponse/list-campaigns/list-campaigns.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-getresponse-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { getresponse: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("getresponse/add-contact@1", () => {
  const input = { email: "ada@example.com", campaignId: "C1", name: "Ada", tagIds: [ "t1" ] };

  test("POST /contacts: what it sends and what it answers", async () => {
    const out = await addContact(input as any, ctx());
    expect(out).toEqual({ queued: true } as any);
    fits(out, addContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts");
    expect(req.body).toEqual({ email: "ada@example.com", campaign: { campaignId: "C1" }, name: "Ada", tags: [ { tagId: "t1" } ] });
  });
});

describe("getresponse/find-contacts@1", () => {
  const input = { email: "ada@example.com", exact: true };

  test("GET /contacts: what it sends and what it answers", async () => {
    const out = await findContacts(input as any, ctx());
    expect(out).toEqual({ contacts: [ { id: "pV3r", email: "ada@example.com", name: "Ada", campaignId: "C1", campaign: "news", createdAt: "2026-01-01T00:00:00Z" } ] } as any);
    fits(out, findContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/contacts");
    expect(Object.fromEntries(req.query)).toEqual({ "query[email]": "ada@example.com", additionalFlags: "exactMatch", perPage: "100" });
  });
});

describe("getresponse/list-campaigns@1", () => {
  const input = { name: "news" };

  test("GET /campaigns: what it sends and what it answers", async () => {
    const out = await listCampaigns(input as any, ctx());
    expect(out).toEqual({ campaigns: [ { id: "C1", name: "news", default: true } ] } as any);
    fits(out, listCampaignsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/campaigns");
    expect(Object.fromEntries(req.query)).toEqual({ "query[name]": "news", perPage: "100" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [addContact, { email: "ada@example.com", campaignId: "C1", name: "Ada", tagIds: [ "t1" ] }, addContactContract, "/contacts"],
  [findContacts, { email: "ada@example.com", exact: true }, findContactsContract, "/contacts"],
  [listCampaigns, { name: "news" }, listCampaignsContract, "/campaigns"],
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
    const e: any = await run(input, ctx({ connections: { getresponse: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
