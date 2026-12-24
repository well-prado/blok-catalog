// The asana nodes against the fake Asana: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/work";
import getTask from "../nodes/v1/asana/get-task/get-task";
import getTaskContract from "../nodes/v1/asana/get-task/get-task.contract.json";
import createSubtask from "../nodes/v1/asana/create-subtask/create-subtask";
import createSubtaskContract from "../nodes/v1/asana/create-subtask/create-subtask.contract.json";
import deleteTask from "../nodes/v1/asana/delete-task/delete-task";
import deleteTaskContract from "../nodes/v1/asana/delete-task/delete-task.contract.json";
import searchTasks from "../nodes/v1/asana/search-tasks/search-tasks";
import searchTasksContract from "../nodes/v1/asana/search-tasks/search-tasks.contract.json";
import moveToSection from "../nodes/v1/asana/move-to-section/move-to-section";
import moveToSectionContract from "../nodes/v1/asana/move-to-section/move-to-section.contract.json";
import listProjects from "../nodes/v1/asana/list-projects/list-projects";
import listProjectsContract from "../nodes/v1/asana/list-projects/list-projects.contract.json";
import listSections from "../nodes/v1/asana/list-sections/list-sections";
import listSectionsContract from "../nodes/v1/asana/list-sections/list-sections.contract.json";
import verifyWebhook from "../nodes/v1/asana/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/asana/verify-webhook/verify-webhook.contract.json";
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

describe("asana/get-task@1", () => {
  const input = { taskId: "1" };

  test("GET /tasks/1: what it sends and what it answers", async () => {
    const out = await getTask(input as any, ctx());
    expect(out).toEqual({ id: "1", name: "Ship", notes: "", completed: false, completedAt: null, dueOn: null, assignee: "Ada", projects: [ "Web" ], parentId: null, url: "https://asana/1", modifiedAt: "2026-12-01T00:00:00Z", customFields: [ { id: "f1", name: "Stage", value: "Beta" } ] } as any);
    fits(out, getTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/tasks/1");
    expect(Object.fromEntries(req.query)).toEqual({ opt_fields: "name,notes,completed,completed_at,due_on,assignee.name,projects.name,parent,permalink_url,modified_at,custom_fields.name,custom_fields.display_value" });
  });
});

describe("asana/create-subtask@1", () => {
  const input = { parentId: "1", name: "Test" };

  test("POST /tasks/1/subtasks: what it sends and what it answers", async () => {
    const out = await createSubtask(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "2", url: "https://asana/2" } as any);
    fits(out, createSubtaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/tasks/1/subtasks");
    expect(req.body).toEqual({ data: { name: "Test" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createSubtask(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createSubtaskContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("asana/delete-task@1", () => {
  const input = { taskId: "1" };

  test("DELETE /tasks/1: what it sends and what it answers", async () => {
    const out = await deleteTask(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/tasks/1");
  });

  test("already gone: no error", async () => {
    expect(await deleteTask({ taskId: "9" }, ctx())).toEqual({ deleted: false });
  });
});

describe("asana/search-tasks@1", () => {
  const input = { workspaceId: "w1", completed: false };

  test("GET /workspaces/w1/tasks/search: what it sends and what it answers", async () => {
    const out = await searchTasks(input as any, ctx());
    expect(out).toEqual({ tasks: [ { id: "1", name: "Ship", notes: "", completed: false, completedAt: null, dueOn: null, assignee: "Ada", projects: [ "Web" ], parentId: null, url: "https://asana/1", modifiedAt: "2026-12-01T00:00:00Z", customFields: [ { id: "f1", name: "Stage", value: "Beta" } ] } ] } as any);
    fits(out, searchTasksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/workspaces/w1/tasks/search");
    expect(Object.fromEntries(req.query)).toEqual({ completed: "false", sort_by: "modified_at", limit: "50", opt_fields: "name,notes,completed,completed_at,due_on,assignee.name,projects.name,parent,permalink_url,modified_at,custom_fields.name,custom_fields.display_value" });
  });
});

describe("asana/move-to-section@1", () => {
  const input = { taskId: "1", sectionId: "s1" };

  test("POST /sections/s1/addTask: what it sends and what it answers", async () => {
    const out = await moveToSection(input as any, ctx());
    expect(out).toEqual({ status: "moved" } as any);
    fits(out, moveToSectionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/sections/s1/addTask");
    expect(req.body).toEqual({ data: { task: "1" } });
  });
});

describe("asana/list-projects@1", () => {
  const input = { workspaceId: "w1" };

  test("GET /projects: what it sends and what it answers", async () => {
    const out = await listProjects(input as any, ctx());
    expect(out).toEqual({ projects: [ { id: "p1", name: "Web" } ], offset: null } as any);
    fits(out, listProjectsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/projects");
    expect(Object.fromEntries(req.query)).toEqual({ workspace: "w1", archived: "false", limit: "50" });
  });
});

describe("asana/list-sections@1", () => {
  const input = { projectId: "p1" };

  test("GET /projects/p1/sections: what it sends and what it answers", async () => {
    const out = await listSections(input as any, ctx());
    expect(out).toEqual({ sections: [ { id: "s1", name: "Doing" } ] } as any);
    fits(out, listSectionsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/projects/p1/sections");
    expect(Object.fromEntries(req.query)).toEqual({ limit: "100" });
  });
});

describe("asana/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { asana: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"8938709ca0aeaf1b902ce385365125ef41235c21eae3b6be2cd7d96a0759e6f8","body":"{\"events\":[{\"action\":\"changed\",\"resource\":{\"gid\":\"1\",\"resource_type\":\"task\"}}]}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"events":[{"action":"changed","resource":{"gid":"1","resource_type":"task"}}]} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getTask, { taskId: "1" }, getTaskContract, "/tasks/1"],
  [createSubtask, { parentId: "1", name: "Test" }, createSubtaskContract, "/tasks/1/subtasks"],
  [deleteTask, { taskId: "1" }, deleteTaskContract, "/tasks/1"],
  [searchTasks, { workspaceId: "w1", completed: false }, searchTasksContract, "/workspaces/w1/tasks/search"],
  [moveToSection, { taskId: "1", sectionId: "s1" }, moveToSectionContract, "/sections/s1/addTask"],
  [listProjects, { workspaceId: "w1" }, listProjectsContract, "/projects"],
  [listSections, { projectId: "p1" }, listSectionsContract, "/projects/p1/sections"],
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
    if (status === 404 && ["asana/delete-task@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { asana: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
