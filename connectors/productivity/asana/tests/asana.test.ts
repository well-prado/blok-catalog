// The asana nodes against the fake Asana: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createTask from "../nodes/v1/asana/create-task/create-task";
import createTaskContract from "../nodes/v1/asana/create-task/create-task.contract.json";
import updateTask from "../nodes/v1/asana/update-task/update-task";
import updateTaskContract from "../nodes/v1/asana/update-task/update-task.contract.json";
import listTasks from "../nodes/v1/asana/list-tasks/list-tasks";
import listTasksContract from "../nodes/v1/asana/list-tasks/list-tasks.contract.json";
import addComment from "../nodes/v1/asana/add-comment/add-comment";
import addCommentContract from "../nodes/v1/asana/add-comment/add-comment.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-asana-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { asana: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("asana/create-task@1", () => {
  const input = { name: "Call Ada", projectId: "55", dueOn: "2027-01-10" };

  test("POST /tasks: what it sends and what it answers", async () => {
    const out = await createTask(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "120", url: "https://app.asana.com/0/0/120" } as any);
    fits(out, createTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/tasks");
    expect(req.body).toEqual({ data: { name: "Call Ada", due_on: "2027-01-10", projects: [ "55" ] } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createTask(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createTaskContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("asana/update-task@1", () => {
  const input = { taskId: "120", completed: true };

  test("PUT /tasks/120: what it sends and what it answers", async () => {
    const out = await updateTask(input as any, ctx());
    expect(out).toEqual({ id: "120", completed: true } as any);
    fits(out, updateTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/tasks/120");
    expect(req.body).toEqual({ data: { completed: true } });
  });
});

describe("asana/list-tasks@1", () => {
  const input = { projectId: "55", onlyOpen: true };

  test("GET /tasks: what it sends and what it answers", async () => {
    const out = await listTasks(input as any, ctx());
    expect(out).toEqual({ tasks: [ { id: "120", name: "Call Ada", completed: false, dueOn: "2027-01-10", url: "https://app.asana.com/0/0/120" } ], offset: "next1" } as any);
    fits(out, listTasksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/tasks");
    expect(Object.fromEntries(req.query)).toEqual({ project: "55", limit: "50", completed_since: "now", opt_fields: "name,completed,due_on,permalink_url" });
  });
});

describe("asana/add-comment@1", () => {
  const input = { taskId: "120", text: "Done" };

  test("POST /tasks/120/stories: what it sends and what it answers", async () => {
    const out = await addComment(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "s1" } as any);
    fits(out, addCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/tasks/120/stories");
    expect(req.body).toEqual({ data: { text: "Done" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addComment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addCommentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createTask, { name: "Call Ada", projectId: "55", dueOn: "2027-01-10" }, createTaskContract, "/tasks"],
  [updateTask, { taskId: "120", completed: true }, updateTaskContract, "/tasks/120"],
  [listTasks, { projectId: "55", onlyOpen: true }, listTasksContract, "/tasks"],
  [addComment, { taskId: "120", text: "Done" }, addCommentContract, "/tasks/120/stories"],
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
    const e: any = await run(input, ctx({ connections: { asana: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
