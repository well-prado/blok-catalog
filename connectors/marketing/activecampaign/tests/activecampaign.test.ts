// The activecampaign nodes against the fake ActiveCampaign: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertContact from "../nodes/v1/activecampaign/upsert-contact/upsert-contact";
import upsertContactContract from "../nodes/v1/activecampaign/upsert-contact/upsert-contact.contract.json";
import tagContact from "../nodes/v1/activecampaign/tag-contact/tag-contact";
import tagContactContract from "../nodes/v1/activecampaign/tag-contact/tag-contact.contract.json";
import setListStatus from "../nodes/v1/activecampaign/set-list-status/set-list-status";
import setListStatusContract from "../nodes/v1/activecampaign/set-list-status/set-list-status.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-activecampaign-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { activecampaign: { ...conn, url: fake.url } },
  ...over,
});

describe("activecampaign/upsert-contact@1", () => {
  const input = { email: "ada@example.com", firstName: "Ada", fields: [ { id: "1", value: "x" } ] };

  test("POST /api/3/contact/sync: what it sends and what it answers", async () => {
    const out = await upsertContact(input as any, ctx());
    expect(out).toEqual({ id: "7", email: "ada@example.com" } as any);
    fits(out, upsertContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/3/contact/sync");
    expect(req.body).toEqual({ contact: { email: "ada@example.com", firstName: "Ada", fieldValues: [ { field: "1", value: "x" } ] } });
  });
});

describe("activecampaign/tag-contact@1", () => {
  const input = { contactId: "7", tagId: "3" };

  test("POST /api/3/contactTags: what it sends and what it answers", async () => {
    const out = await tagContact(input as any, ctx());
    expect(out).toEqual({ id: "11" } as any);
    fits(out, tagContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/3/contactTags");
    expect(req.body).toEqual({ contactTag: { contact: "7", tag: "3" } });
  });
});

describe("activecampaign/set-list-status@1", () => {
  const input = { contactId: "7", listId: "2", subscribed: true };

  test("POST /api/3/contactLists: what it sends and what it answers", async () => {
    const out = await setListStatus(input as any, ctx());
    expect(out).toEqual({ updated: true } as any);
    fits(out, setListStatusContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/3/contactLists");
    expect(req.body).toEqual({ contactList: { list: "2", contact: "7", status: 1 } });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertContact, { email: "ada@example.com", firstName: "Ada", fields: [ { id: "1", value: "x" } ] }, upsertContactContract, "/api/3/contact/sync"],
  [tagContact, { contactId: "7", tagId: "3" }, tagContactContract, "/api/3/contactTags"],
  [setListStatus, { contactId: "7", listId: "2", subscribed: true }, setListStatusContract, "/api/3/contactLists"],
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
    const e: any = await run(input, ctx({ connections: { activecampaign: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
