// The clickup nodes against the fake ClickUp: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createTask from "../nodes/v1/clickup/create-task/create-task";
import createTaskContract from "../nodes/v1/clickup/create-task/create-task.contract.json";
import updateTask from "../nodes/v1/clickup/update-task/update-task";
import updateTaskContract from "../nodes/v1/clickup/update-task/update-task.contract.json";
import listTasks from "../nodes/v1/clickup/list-tasks/list-tasks";
import listTasksContract from "../nodes/v1/clickup/list-tasks/list-tasks.contract.json";
import addComment from "../nodes/v1/clickup/add-comment/add-comment";
import addCommentContract from "../nodes/v1/clickup/add-comment/add-comment.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-clickup-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { clickup: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("clickup/create-task@1", () => {
  const input = { listId: "901", name: "Call Ada", priority: 2, dueDate: 1767225600000 };

  test("POST /list/901/task: what it sends and what it answers", async () => {
    const out = await createTask(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "86abc", url: "https://app.clickup.com/t/86abc" } as any);
    fits(out, createTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/list/901/task");
    expect(req.body).toEqual({ name: "Call Ada", priority: 2, due_date: 1767225600000 });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createTask(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createTaskContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("clickup/update-task@1", () => {
  const input = { taskId: "86abc", status: "to do" };

  test("PUT /task/86abc: what it sends and what it answers", async () => {
    const out = await updateTask(input as any, ctx());
    expect(out).toEqual({ id: "86abc", url: "https://app.clickup.com/t/86abc", taskStatus: "to do" } as any);
    fits(out, updateTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/task/86abc");
    expect(req.body).toEqual({ status: "to do" });
  });
});

describe("clickup/list-tasks@1", () => {
  const input = { listId: "901", includeClosed: true };

  test("GET /list/901/task: what it sends and what it answers", async () => {
    const out = await listTasks(input as any, ctx());
    expect(out).toEqual({ tasks: [ { id: "86abc", name: "Call Ada", taskStatus: "to do", url: "https://app.clickup.com/t/86abc", dueDate: "1767225600000" } ], lastPage: true } as any);
    fits(out, listTasksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/list/901/task");
    expect(Object.fromEntries(req.query)).toEqual({ page: "0", include_closed: "true" });
  });
});

describe("clickup/add-comment@1", () => {
  const input = { taskId: "86abc", text: "Done" };

  test("POST /task/86abc/comment: what it sends and what it answers", async () => {
    const out = await addComment(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "458" } as any);
    fits(out, addCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/task/86abc/comment");
    expect(req.body).toEqual({ comment_text: "Done", notify_all: false });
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
  [createTask, { listId: "901", name: "Call Ada", priority: 2, dueDate: 1767225600000 }, createTaskContract, "/list/901/task"],
  [updateTask, { taskId: "86abc", status: "to do" }, updateTaskContract, "/task/86abc"],
  [listTasks, { listId: "901", includeClosed: true }, listTasksContract, "/list/901/task"],
  [addComment, { taskId: "86abc", text: "Done" }, addCommentContract, "/task/86abc/comment"],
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
    const e: any = await run(input, ctx({ connections: { clickup: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
