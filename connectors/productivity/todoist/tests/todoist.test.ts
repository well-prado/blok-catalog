// The todoist nodes against the fake Todoist: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createTask from "../nodes/v1/todoist/create-task/create-task";
import createTaskContract from "../nodes/v1/todoist/create-task/create-task.contract.json";
import closeTask from "../nodes/v1/todoist/close-task/close-task";
import closeTaskContract from "../nodes/v1/todoist/close-task/close-task.contract.json";
import listTasks from "../nodes/v1/todoist/list-tasks/list-tasks";
import listTasksContract from "../nodes/v1/todoist/list-tasks/list-tasks.contract.json";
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

describe("todoist/create-task@1", () => {
  const input = { content: "Buy milk", labels: [ "home" ], dueString: "amanhã", dueLang: "pt" };

  test("POST /api/v1/tasks: what it sends and what it answers", async () => {
    const out = await createTask(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "6X" } as any);
    fits(out, createTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/tasks");
    expect(req.body).toEqual({ content: "Buy milk", labels: [ "home" ], due_string: "amanhã", due_lang: "pt" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createTask(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createTaskContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("todoist/close-task@1", () => {
  const input = { taskId: "6X" };

  test("POST /api/v1/tasks/6X/close: what it sends and what it answers", async () => {
    const out = await closeTask(input as any, ctx());
    expect(out).toEqual({ id: "6X" } as any);
    fits(out, closeTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/tasks/6X/close");
  });
});

describe("todoist/list-tasks@1", () => {
  const input = { projectId: "p1" };

  test("GET /api/v1/tasks: what it sends and what it answers", async () => {
    const out = await listTasks(input as any, ctx());
    expect(out).toEqual({ tasks: [ { id: "6X", content: "Buy milk", description: "", projectId: "p1", labels: [ "home" ], priority: 1, dueDate: "2027-01-10" } ], cursor: null } as any);
    fits(out, listTasksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/tasks");
    expect(Object.fromEntries(req.query)).toEqual({ project_id: "p1", limit: "50" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createTask, { content: "Buy milk", labels: [ "home" ], dueString: "amanhã", dueLang: "pt" }, createTaskContract, "/api/v1/tasks"],
  [closeTask, { taskId: "6X" }, closeTaskContract, "/api/v1/tasks/6X/close"],
  [listTasks, { projectId: "p1" }, listTasksContract, "/api/v1/tasks"],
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
    const e: any = await run(input, ctx({ connections: { todoist: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
