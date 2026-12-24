// The google-admin nodes against the fake Google Workspace Admin: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createUser from "../nodes/v1/google-admin/create-user/create-user";
import createUserContract from "../nodes/v1/google-admin/create-user/create-user.contract.json";
import updateUser from "../nodes/v1/google-admin/update-user/update-user";
import updateUserContract from "../nodes/v1/google-admin/update-user/update-user.contract.json";
import listUsers from "../nodes/v1/google-admin/list-users/list-users";
import listUsersContract from "../nodes/v1/google-admin/list-users/list-users.contract.json";
import addToGroup from "../nodes/v1/google-admin/add-to-group/add-to-group";
import addToGroupContract from "../nodes/v1/google-admin/add-to-group/add-to-group.contract.json";
import removeFromGroup from "../nodes/v1/google-admin/remove-from-group/remove-from-group";
import removeFromGroupContract from "../nodes/v1/google-admin/remove-from-group/remove-from-group.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-admin-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-admin/create-user@1", () => {
  const input = { email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", password: "first-day" };

  test("POST /admin/directory/v1/users: what it sends and what it answers", async () => {
    const out = await createUser(input as any, ctx());
    expect(out).toEqual({ user: { id: "1090", email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", suspended: false, admin: false, orgUnit: "/", lastLoginAt: null } } as any);
    fits(out, createUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/admin/directory/v1/users");
    expect(req.body).toEqual({ primaryEmail: "ada@example.com", name: { givenName: "Ada", familyName: "Lovelace" }, password: "first-day", changePasswordAtNextLogin: true });
  });
});

describe("google-admin/update-user@1", () => {
  const input = { user: "1090", suspended: true };

  test("PATCH /admin/directory/v1/users/1090: what it sends and what it answers", async () => {
    const out = await updateUser(input as any, ctx());
    expect(out).toEqual({ user: { id: "1090", email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", suspended: true, admin: false, orgUnit: "/", lastLoginAt: null } } as any);
    fits(out, updateUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/admin/directory/v1/users/1090");
    expect(req.body).toEqual({ suspended: true });
  });
});

describe("google-admin/list-users@1", () => {
  const input = { query: "isSuspended=false" };

  test("GET /admin/directory/v1/users: what it sends and what it answers", async () => {
    const out = await listUsers(input as any, ctx());
    expect(out).toEqual({ users: [ { id: "1090", email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", suspended: false, admin: false, orgUnit: "/", lastLoginAt: null } ], cursor: null } as any);
    fits(out, listUsersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/admin/directory/v1/users");
    expect(Object.fromEntries(req.query)).toEqual({ customer: "my_customer", query: "isSuspended=false", maxResults: "100", orderBy: "email" });
  });
});

describe("google-admin/add-to-group@1", () => {
  const input = { group: "g1", email: "ada@example.com" };

  test("POST /admin/directory/v1/groups/g1/members: what it sends and what it answers", async () => {
    const out = await addToGroup(input as any, ctx());
    expect(out).toEqual({ memberId: "m1", role: "MEMBER" } as any);
    fits(out, addToGroupContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/admin/directory/v1/groups/g1/members");
    expect(req.body).toEqual({ email: "ada@example.com", role: "MEMBER" });
  });
});

describe("google-admin/remove-from-group@1", () => {
  const input = { group: "g1", member: "m1" };

  test("DELETE /admin/directory/v1/groups/g1/members/m1: what it sends and what it answers", async () => {
    const out = await removeFromGroup(input as any, ctx());
    expect(out).toEqual({ removed: true } as any);
    fits(out, removeFromGroupContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/admin/directory/v1/groups/g1/members/m1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createUser, { email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", password: "first-day" }, createUserContract, "/admin/directory/v1/users"],
  [updateUser, { user: "1090", suspended: true }, updateUserContract, "/admin/directory/v1/users/1090"],
  [listUsers, { query: "isSuspended=false" }, listUsersContract, "/admin/directory/v1/users"],
  [addToGroup, { group: "g1", email: "ada@example.com" }, addToGroupContract, "/admin/directory/v1/groups/g1/members"],
  [removeFromGroup, { group: "g1", member: "m1" }, removeFromGroupContract, "/admin/directory/v1/groups/g1/members/m1"],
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
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
