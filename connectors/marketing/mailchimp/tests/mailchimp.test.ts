// The mailchimp nodes against the fake Mailchimp: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertMember from "../nodes/v1/mailchimp/upsert-member/upsert-member";
import upsertMemberContract from "../nodes/v1/mailchimp/upsert-member/upsert-member.contract.json";
import tagMember from "../nodes/v1/mailchimp/tag-member/tag-member";
import tagMemberContract from "../nodes/v1/mailchimp/tag-member/tag-member.contract.json";
import getMember from "../nodes/v1/mailchimp/get-member/get-member";
import getMemberContract from "../nodes/v1/mailchimp/get-member/get-member.contract.json";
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

describe("mailchimp/upsert-member@1", () => {
  const input = { listId: "a1", email: "Ada@Example.com", mergeFields: { FNAME: "Ada" } };

  test("PUT /3.0/lists/a1/members/3e3417d7ef77d5932a6734b916515ed5: what it sends and what it answers", async () => {
    const out = await upsertMember(input as any, ctx());
    expect(out).toEqual({ id: "m1", memberStatus: "pending" } as any);
    fits(out, upsertMemberContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/3.0/lists/a1/members/3e3417d7ef77d5932a6734b916515ed5");
    expect(req.body).toEqual({ email_address: "Ada@Example.com", status_if_new: "pending", merge_fields: { FNAME: "Ada" } });
  });
});

describe("mailchimp/tag-member@1", () => {
  const input = { listId: "a1", email: "ada@example.com", add: [ "vip" ], remove: [ "cold" ] };

  test("POST /3.0/lists/a1/members/3e3417d7ef77d5932a6734b916515ed5/tags: what it sends and what it answers", async () => {
    const out = await tagMember(input as any, ctx());
    expect(out).toEqual({ email: "ada@example.com" } as any);
    fits(out, tagMemberContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/3.0/lists/a1/members/3e3417d7ef77d5932a6734b916515ed5/tags");
    expect(req.body).toEqual({ tags: [ { name: "vip", status: "active" }, { name: "cold", status: "inactive" } ] });
  });
});

describe("mailchimp/get-member@1", () => {
  const input = { listId: "a1", email: "ada@example.com" };

  test("GET /3.0/lists/a1/members/3e3417d7ef77d5932a6734b916515ed5: what it sends and what it answers", async () => {
    const out = await getMember(input as any, ctx());
    expect(out).toEqual({ id: "m1", memberStatus: "subscribed", mergeFields: { FNAME: "Ada" }, tags: [ "vip" ] } as any);
    fits(out, getMemberContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/3.0/lists/a1/members/3e3417d7ef77d5932a6734b916515ed5");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertMember, { listId: "a1", email: "Ada@Example.com", mergeFields: { FNAME: "Ada" } }, upsertMemberContract, "/3.0/lists/a1/members/3e3417d7ef77d5932a6734b916515ed5"],
  [tagMember, { listId: "a1", email: "ada@example.com", add: [ "vip" ], remove: [ "cold" ] }, tagMemberContract, "/3.0/lists/a1/members/3e3417d7ef77d5932a6734b916515ed5/tags"],
  [getMember, { listId: "a1", email: "ada@example.com" }, getMemberContract, "/3.0/lists/a1/members/3e3417d7ef77d5932a6734b916515ed5"],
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
