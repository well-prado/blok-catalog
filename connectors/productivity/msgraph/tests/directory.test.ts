// The msgraph nodes against the fake Microsoft Graph: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/directory";
import listTodos from "../nodes/v1/msgraph/list-todos/list-todos";
import listTodosContract from "../nodes/v1/msgraph/list-todos/list-todos.contract.json";
import createTodo from "../nodes/v1/msgraph/create-todo/create-todo";
import createTodoContract from "../nodes/v1/msgraph/create-todo/create-todo.contract.json";
import updateTodo from "../nodes/v1/msgraph/update-todo/update-todo";
import updateTodoContract from "../nodes/v1/msgraph/update-todo/update-todo.contract.json";
import listUsers from "../nodes/v1/msgraph/list-users/list-users";
import listUsersContract from "../nodes/v1/msgraph/list-users/list-users.contract.json";
import createUser from "../nodes/v1/msgraph/create-user/create-user";
import createUserContract from "../nodes/v1/msgraph/create-user/create-user.contract.json";
import updateUser from "../nodes/v1/msgraph/update-user/update-user";
import updateUserContract from "../nodes/v1/msgraph/update-user/update-user.contract.json";
import addToGroup from "../nodes/v1/msgraph/add-to-group/add-to-group";
import addToGroupContract from "../nodes/v1/msgraph/add-to-group/add-to-group.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-msgraph-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { msgraph: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("msgraph/list-todos@1", () => {
  const input = { openOnly: true };

  test("GET /v1.0/me/todo/lists/tasks/tasks: what it sends and what it answers", async () => {
    const out = await listTodos(input as any, ctx());
    expect(out).toEqual({ todos: [ { id: "t1", title: "Pay", notes: "Boleto", status: "notStarted", important: true, dueAt: "2026-01-10T00:00:00.0000000" } ], cursor: null } as any);
    fits(out, listTodosContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/me/todo/lists/tasks/tasks");
    expect(Object.fromEntries(req.query)).toEqual({ $top: "25", $filter: "status ne 'completed'" });
  });
});

describe("msgraph/create-todo@1", () => {
  const input = { title: "Pay", dueDate: "2026-01-10", important: true };

  test("POST /v1.0/me/todo/lists/tasks/tasks: what it sends and what it answers", async () => {
    const out = await createTodo(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "t1" } as any);
    fits(out, createTodoContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1.0/me/todo/lists/tasks/tasks");
    expect(req.body).toEqual({ title: "Pay", importance: "high", dueDateTime: { dateTime: "2026-01-10T00:00:00", timeZone: "UTC" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createTodo(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createTodoContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("msgraph/update-todo@1", () => {
  const input = { id: "t1", completed: true };

  test("PATCH /v1.0/me/todo/lists/tasks/tasks/t1: what it sends and what it answers", async () => {
    const out = await updateTodo(input as any, ctx());
    expect(out).toEqual({ todo: { id: "t1", title: "Pay", notes: "Boleto", status: "completed", important: true, dueAt: "2026-01-10T00:00:00.0000000" } } as any);
    fits(out, updateTodoContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/v1.0/me/todo/lists/tasks/tasks/t1");
    expect(req.body).toEqual({ status: "completed" });
  });
});

describe("msgraph/list-users@1", () => {
  const input = { filter: "accountEnabled eq true" };

  test("GET /v1.0/users: what it sends and what it answers", async () => {
    const out = await listUsers(input as any, ctx());
    expect(out).toEqual({ users: [ { id: "u1", userName: "ada@acme.com", name: "Ada Lovelace", email: null, jobTitle: "Engineer", department: null, enabled: true } ], cursor: null } as any);
    fits(out, listUsersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/users");
    expect(Object.fromEntries(req.query)).toEqual({ $select: "id,userPrincipalName,displayName,mail,jobTitle,department,accountEnabled", $top: "100", $filter: "accountEnabled eq true" });
  });
});

describe("msgraph/create-user@1", () => {
  const input = { userName: "ada@acme.com", name: "Ada Lovelace", password: "first-day" };

  test("POST /v1.0/users: what it sends and what it answers", async () => {
    const out = await createUser(input as any, ctx());
    expect(out).toEqual({ id: "u1", userName: "ada@acme.com" } as any);
    fits(out, createUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1.0/users");
    expect(req.body).toEqual({ accountEnabled: true, displayName: "Ada Lovelace", userPrincipalName: "ada@acme.com", mailNickname: "ada", passwordProfile: { password: "first-day", forceChangePasswordNextSignIn: true } });
  });
});

describe("msgraph/update-user@1", () => {
  const input = { user: "u1", enabled: false };

  test("PATCH /v1.0/users/u1: what it sends and what it answers", async () => {
    const out = await updateUser(input as any, ctx());
    expect(out).toEqual({ updated: true } as any);
    fits(out, updateUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/v1.0/users/u1");
    expect(req.body).toEqual({ accountEnabled: false });
  });
});

describe("msgraph/add-to-group@1", () => {
  const input = { groupId: "g1", userId: "u1" };

  test("POST /v1.0/groups/g1/members/$ref: what it sends and what it answers", async () => {
    const out = await addToGroup(input as any, ctx());
    expect(out).toEqual({ added: true } as any);
    fits(out, addToGroupContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1.0/groups/g1/members/$ref");
    expect(req.body).toEqual({ "@odata.id": "https://graph.microsoft.com/v1.0/directoryObjects/u1" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listTodos, { openOnly: true }, listTodosContract, "/v1.0/me/todo/lists/tasks/tasks"],
  [createTodo, { title: "Pay", dueDate: "2026-01-10", important: true }, createTodoContract, "/v1.0/me/todo/lists/tasks/tasks"],
  [updateTodo, { id: "t1", completed: true }, updateTodoContract, "/v1.0/me/todo/lists/tasks/tasks/t1"],
  [listUsers, { filter: "accountEnabled eq true" }, listUsersContract, "/v1.0/users"],
  [createUser, { userName: "ada@acme.com", name: "Ada Lovelace", password: "first-day" }, createUserContract, "/v1.0/users"],
  [updateUser, { user: "u1", enabled: false }, updateUserContract, "/v1.0/users/u1"],
  [addToGroup, { groupId: "g1", userId: "u1" }, addToGroupContract, "/v1.0/groups/g1/members/$ref"],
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
    const e: any = await run(input, ctx({ connections: { msgraph: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
