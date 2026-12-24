// The google-tasks nodes against the fake the Google Tasks API: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createTask from "../nodes/v1/google-tasks/create-task/create-task";
import createTaskContract from "../nodes/v1/google-tasks/create-task/create-task.contract.json";
import completeTask from "../nodes/v1/google-tasks/complete-task/complete-task";
import completeTaskContract from "../nodes/v1/google-tasks/complete-task/complete-task.contract.json";
import listTasks from "../nodes/v1/google-tasks/list-tasks/list-tasks";
import listTasksContract from "../nodes/v1/google-tasks/list-tasks/list-tasks.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-tasks-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-tasks/create-task@1", () => {
  const input = { title: "Buy milk", listId: "l1", dueOn: "2027-01-10" };

  test("POST /tasks/v1/lists/l1/tasks: what it sends and what it answers", async () => {
    const out = await createTask(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "t1" } as any);
    fits(out, createTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/tasks/v1/lists/l1/tasks");
    expect(req.body).toEqual({ title: "Buy milk", due: "2027-01-10T00:00:00.000Z" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createTask(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createTaskContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("google-tasks/complete-task@1", () => {
  const input = { taskId: "t1", listId: "l1" };

  test("PATCH /tasks/v1/lists/l1/tasks/t1: what it sends and what it answers", async () => {
    const out = await completeTask(input as any, ctx());
    expect(out).toEqual({ id: "t1" } as any);
    fits(out, completeTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/tasks/v1/lists/l1/tasks/t1");
    expect(req.body).toEqual({ status: "completed" });
  });
});

describe("google-tasks/list-tasks@1", () => {
  const input = { listId: "l1" };

  test("GET /tasks/v1/lists/l1/tasks: what it sends and what it answers", async () => {
    const out = await listTasks(input as any, ctx());
    expect(out).toEqual({ tasks: [ { id: "t1", title: "Buy milk", notes: "2 L", done: false, dueOn: "2027-01-10" } ], cursor: null } as any);
    fits(out, listTasksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/tasks/v1/lists/l1/tasks");
    expect(Object.fromEntries(req.query)).toEqual({ maxResults: "50", showCompleted: "false" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createTask, { title: "Buy milk", listId: "l1", dueOn: "2027-01-10" }, createTaskContract, "/tasks/v1/lists/l1/tasks"],
  [completeTask, { taskId: "t1", listId: "l1" }, completeTaskContract, "/tasks/v1/lists/l1/tasks/t1"],
  [listTasks, { listId: "l1" }, listTasksContract, "/tasks/v1/lists/l1/tasks"],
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
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
