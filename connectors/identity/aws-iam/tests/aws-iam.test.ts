// The aws-iam nodes against the fake AWS IAM: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listUsers from "../nodes/v1/aws-iam/list-users/list-users";
import listUsersContract from "../nodes/v1/aws-iam/list-users/list-users.contract.json";
import getUser from "../nodes/v1/aws-iam/get-user/get-user";
import getUserContract from "../nodes/v1/aws-iam/get-user/get-user.contract.json";
import createUser from "../nodes/v1/aws-iam/create-user/create-user";
import createUserContract from "../nodes/v1/aws-iam/create-user/create-user.contract.json";
import deleteUser from "../nodes/v1/aws-iam/delete-user/delete-user";
import deleteUserContract from "../nodes/v1/aws-iam/delete-user/delete-user.contract.json";
import listGroups from "../nodes/v1/aws-iam/list-groups/list-groups";
import listGroupsContract from "../nodes/v1/aws-iam/list-groups/list-groups.contract.json";
import addToGroup from "../nodes/v1/aws-iam/add-to-group/add-to-group";
import addToGroupContract from "../nodes/v1/aws-iam/add-to-group/add-to-group.contract.json";
import removeFromGroup from "../nodes/v1/aws-iam/remove-from-group/remove-from-group";
import removeFromGroupContract from "../nodes/v1/aws-iam/remove-from-group/remove-from-group.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessKeyId: "fake-aws-iam-accesskeyid", secretAccessKey: "fake-aws-iam-secretaccesskey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "aws-iam": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("aws-iam/list-users@1", () => {
  const input = { limit: 2 };

  test("POST /: what it sends and what it answers", async () => {
    const out = await listUsers(input as any, ctx());
    expect(out).toEqual({ users: [ { userName: "ada", userId: "AIDA1", arn: "arn:aws:iam::123456789012:user/ada", path: "/", createdAt: "2026-01-01T00:00:00Z", passwordLastUsedAt: null }, { userName: "bob", userId: "AIDA1", arn: "arn:aws:iam::123456789012:user/bob", path: "/", createdAt: "2026-01-01T00:00:00Z", passwordLastUsedAt: null } ], nextMarker: "m2" } as any);
    fits(out, listUsersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ Action: "ListUsers", MaxItems: "2", Version: "2010-05-08" });
  });

  test.each([["Throttling", 400, "rate_limited"], ["SignatureDoesNotMatch", 403, "unauthorized"], ["LimitExceeded", 409, "quota_exceeded"], ["ConcurrentModification", 409, "upstream_unavailable"]])("IAM's %s: its own code", async (name, status, code) => {
    fake.script({ path: "/", status, headers: { "content-type": "text/xml" }, body: `<ErrorResponse><Error><Type>Sender</Type><Code>${name}</Code><Message>it&apos;s refused</Message></Error></ErrorResponse>` });
    const e = await failure(listUsers({}, ctx()), listUsersContract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("it's refused");
  });
});

describe("aws-iam/get-user@1", () => {
  const input = { userName: "ada" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await getUser(input as any, ctx());
    expect(out).toEqual({ user: { userName: "ada", userId: "AIDA1", arn: "arn:aws:iam::123456789012:user/ada", path: "/", createdAt: "2026-01-01T00:00:00Z", passwordLastUsedAt: null }, groups: [ "devs" ] } as any);
    fits(out, getUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ Action: "ListGroupsForUser", UserName: "ada", MaxItems: "1000", Version: "2010-05-08" });
  });
});

describe("aws-iam/create-user@1", () => {
  const input = { userName: "ada", tags: { team: "sales" } };

  test("POST /: what it sends and what it answers", async () => {
    const out = await createUser(input as any, ctx());
    expect(out).toEqual({ user: { userName: "ada", userId: "AIDA1", arn: "arn:aws:iam::123456789012:user/ada", path: "/", createdAt: "2026-01-01T00:00:00Z", passwordLastUsedAt: null } } as any);
    fits(out, createUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ Action: "CreateUser", UserName: "ada", "Tags.member.1.Key": "team", "Tags.member.1.Value": "sales", Version: "2010-05-08" });
  });
});

describe("aws-iam/delete-user@1", () => {
  const input = { userName: "ada" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await deleteUser(input as any, ctx());
    expect(out).toEqual({ status: "deleted" } as any);
    fits(out, deleteUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ Action: "DeleteUser", UserName: "ada", Version: "2010-05-08" });
  });
});

describe("aws-iam/list-groups@1", () => {
  const input = {};

  test("POST /: what it sends and what it answers", async () => {
    const out = await listGroups(input as any, ctx());
    expect(out).toEqual({ groups: [ { groupName: "devs", groupId: "AGPA1", arn: "arn:aws:iam::123456789012:group/devs", createdAt: "2026-01-01T00:00:00Z" } ], nextMarker: null } as any);
    fits(out, listGroupsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ Action: "ListGroups", MaxItems: "100", Version: "2010-05-08" });
  });
});

describe("aws-iam/add-to-group@1", () => {
  const input = { userName: "ada", groupName: "devs" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await addToGroup(input as any, ctx());
    expect(out).toEqual({ status: "added" } as any);
    fits(out, addToGroupContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ Action: "AddUserToGroup", UserName: "ada", GroupName: "devs", Version: "2010-05-08" });
  });
});

describe("aws-iam/remove-from-group@1", () => {
  const input = { userName: "ada", groupName: "devs" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await removeFromGroup(input as any, ctx());
    expect(out).toEqual({ status: "removed" } as any);
    fits(out, removeFromGroupContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ Action: "RemoveUserFromGroup", UserName: "ada", GroupName: "devs", Version: "2010-05-08" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listUsers, { limit: 2 }, listUsersContract, "/"],
  [getUser, { userName: "ada" }, getUserContract, "/"],
  [createUser, { userName: "ada", tags: { team: "sales" } }, createUserContract, "/"],
  [deleteUser, { userName: "ada" }, deleteUserContract, "/"],
  [listGroups, {}, listGroupsContract, "/"],
  [addToGroup, { userName: "ada", groupName: "devs" }, addToGroupContract, "/"],
  [removeFromGroup, { userName: "ada", groupName: "devs" }, removeFromGroupContract, "/"],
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
    const e: any = await run(input, ctx({ connections: { "aws-iam": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
