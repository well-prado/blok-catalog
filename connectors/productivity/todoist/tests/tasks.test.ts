// The todoist nodes against the fake Todoist: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/tasks";
import getTask from "../nodes/v1/todoist/get-task/get-task";
import getTaskContract from "../nodes/v1/todoist/get-task/get-task.contract.json";
import updateTask from "../nodes/v1/todoist/update-task/update-task";
import updateTaskContract from "../nodes/v1/todoist/update-task/update-task.contract.json";
import moveTask from "../nodes/v1/todoist/move-task/move-task";
import moveTaskContract from "../nodes/v1/todoist/move-task/move-task.contract.json";
import reopenTask from "../nodes/v1/todoist/reopen-task/reopen-task";
import reopenTaskContract from "../nodes/v1/todoist/reopen-task/reopen-task.contract.json";
import deleteTask from "../nodes/v1/todoist/delete-task/delete-task";
import deleteTaskContract from "../nodes/v1/todoist/delete-task/delete-task.contract.json";
import addComment from "../nodes/v1/todoist/add-comment/add-comment";
import addCommentContract from "../nodes/v1/todoist/add-comment/add-comment.contract.json";
import listProjects from "../nodes/v1/todoist/list-projects/list-projects";
import listProjectsContract from "../nodes/v1/todoist/list-projects/list-projects.contract.json";
import verifyWebhook from "../nodes/v1/todoist/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/todoist/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-todoist-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { todoist: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("todoist/get-task@1", () => {
  const input = { taskId: "6X" };

  test("GET /api/v1/tasks/6X: what it sends and what it answers", async () => {
    const out = await getTask(input as any, ctx());
    expect(out).toEqual({ id: "6X", content: "Buy milk", description: "", projectId: "p1", sectionId: null, labels: [ "home" ], priority: 1, dueDate: "2027-01-10", assigneeId: null, done: false, url: "https://app.todoist.com/app/task/6X" } as any);
    fits(out, getTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/tasks/6X");
  });
});

describe("todoist/update-task@1", () => {
  const input = { taskId: "6X", due: "tomorrow" };

  test("POST /api/v1/tasks/6X: what it sends and what it answers", async () => {
    const out = await updateTask(input as any, ctx());
    expect(out).toEqual({ id: "6X", content: "Buy milk", description: "", projectId: "p1", sectionId: null, labels: [ "home" ], priority: 1, dueDate: "2027-01-10", assigneeId: null, done: false, url: "https://app.todoist.com/app/task/6X" } as any);
    fits(out, updateTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/tasks/6X");
    expect(req.body).toEqual({ due_string: "tomorrow" });
  });
});

describe("todoist/move-task@1", () => {
  const input = { taskId: "6X", projectId: "p1" };

  test("POST /api/v1/tasks/6X/move: what it sends and what it answers", async () => {
    const out = await moveTask(input as any, ctx());
    expect(out).toEqual({ id: "6X", content: "Buy milk", description: "", projectId: "p1", sectionId: null, labels: [ "home" ], priority: 1, dueDate: "2027-01-10", assigneeId: null, done: false, url: "https://app.todoist.com/app/task/6X" } as any);
    fits(out, moveTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/tasks/6X/move");
    expect(req.body).toEqual({ project_id: "p1" });
  });
});

describe("todoist/reopen-task@1", () => {
  const input = { taskId: "6X" };

  test("POST /api/v1/tasks/6X/reopen: what it sends and what it answers", async () => {
    const out = await reopenTask(input as any, ctx());
    expect(out).toEqual({ status: "open" } as any);
    fits(out, reopenTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/tasks/6X/reopen");
  });
});

describe("todoist/delete-task@1", () => {
  const input = { taskId: "6X" };

  test("DELETE /api/v1/tasks/6X: what it sends and what it answers", async () => {
    const out = await deleteTask(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/api/v1/tasks/6X");
  });

  test("already gone: no error", async () => {
    expect(await deleteTask({ taskId: "6Y" }, ctx())).toEqual({ deleted: false });
  });
});

describe("todoist/add-comment@1", () => {
  const input = { taskId: "6X", text: "Done" };

  test("POST /api/v1/comments: what it sends and what it answers", async () => {
    const out = await addComment(input as any, ctx());
    expect(out).toEqual({ status: "created", commentId: "c1" } as any);
    fits(out, addCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/comments");
    expect(req.body).toEqual({ task_id: "6X", content: "Done" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addComment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addCommentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("todoist/list-projects@1", () => {
  const input = {};

  test("GET /api/v1/projects: what it sends and what it answers", async () => {
    const out = await listProjects(input as any, ctx());
    expect(out).toEqual({ projects: [ { id: "p1", name: "Home", parentId: null, shared: false, inbox: false } ], cursor: null } as any);
    fits(out, listProjectsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/projects");
    expect(Object.fromEntries(req.query)).toEqual({ limit: "100" });
  });
});

describe("todoist/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { todoist: { clientSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"l46hEoUWw4jVwPu3D1DGoCDgsSJtpb4t2BlXRfP4e4Q=","body":"{\"event_name\":\"item:completed\",\"user_id\":\"1\",\"event_data\":{\"id\":\"6X\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"item:completed","event":{"event_name":"item:completed","user_id":"1","event_data":{"id":"6X"}}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("clientSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getTask, { taskId: "6X" }, getTaskContract, "/api/v1/tasks/6X"],
  [updateTask, { taskId: "6X", due: "tomorrow" }, updateTaskContract, "/api/v1/tasks/6X"],
  [moveTask, { taskId: "6X", projectId: "p1" }, moveTaskContract, "/api/v1/tasks/6X/move"],
  [reopenTask, { taskId: "6X" }, reopenTaskContract, "/api/v1/tasks/6X/reopen"],
  [deleteTask, { taskId: "6X" }, deleteTaskContract, "/api/v1/tasks/6X"],
  [addComment, { taskId: "6X", text: "Done" }, addCommentContract, "/api/v1/comments"],
  [listProjects, {}, listProjectsContract, "/api/v1/projects"],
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
    if (status === 404 && ["todoist/delete-task@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { todoist: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
