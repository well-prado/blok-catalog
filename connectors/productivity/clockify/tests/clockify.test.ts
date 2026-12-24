// The clockify nodes against the fake Clockify: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import logTime from "../nodes/v1/clockify/log-time/log-time";
import logTimeContract from "../nodes/v1/clockify/log-time/log-time.contract.json";
import listEntries from "../nodes/v1/clockify/list-entries/list-entries";
import listEntriesContract from "../nodes/v1/clockify/list-entries/list-entries.contract.json";
import listProjects from "../nodes/v1/clockify/list-projects/list-projects";
import listProjectsContract from "../nodes/v1/clockify/list-projects/list-projects.contract.json";
import createProject from "../nodes/v1/clockify/create-project/create-project";
import createProjectContract from "../nodes/v1/clockify/create-project/create-project.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-clockify-apikey", workspaceId: "fake-clockify-workspaceid" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { clockify: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("clockify/log-time@1", () => {
  const input = { start: "2026-12-24T10:00:00Z", end: "2026-12-24T11:00:00Z", projectId: "p1" };

  test("POST /v1/workspaces/fake-clockify-workspaceid/time-entries: what it sends and what it answers", async () => {
    const out = await logTime(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "e1" } as any);
    fits(out, logTimeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/workspaces/fake-clockify-workspaceid/time-entries");
    expect(req.body).toEqual({ start: "2026-12-24T10:00:00Z", end: "2026-12-24T11:00:00Z", projectId: "p1" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await logTime(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, logTimeContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("clockify/list-entries@1", () => {
  const input = { userId: "u1", from: "2026-12-01T00:00:00Z" };

  test("GET /v1/workspaces/fake-clockify-workspaceid/user/u1/time-entries: what it sends and what it answers", async () => {
    const out = await listEntries(input as any, ctx());
    expect(out).toEqual({ entries: [ { id: "e1", description: "Call", projectId: "p1", userId: "u1", billable: true, start: "2026-12-24T10:00:00Z", end: "2026-12-24T11:00:00Z" } ] } as any);
    fits(out, listEntriesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/workspaces/fake-clockify-workspaceid/user/u1/time-entries");
    expect(Object.fromEntries(req.query)).toEqual({ start: "2026-12-01T00:00:00Z", "page-size": "50" });
  });
});

describe("clockify/list-projects@1", () => {
  const input = { archived: false };

  test("GET /v1/workspaces/fake-clockify-workspaceid/projects: what it sends and what it answers", async () => {
    const out = await listProjects(input as any, ctx());
    expect(out).toEqual({ projects: [ { id: "p1", name: "Site", clientId: null, billable: true, archived: false } ] } as any);
    fits(out, listProjectsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/workspaces/fake-clockify-workspaceid/projects");
    expect(Object.fromEntries(req.query)).toEqual({ archived: "false", "page-size": "50" });
  });
});

describe("clockify/create-project@1", () => {
  const input = { name: "Site", public: true };

  test("POST /v1/workspaces/fake-clockify-workspaceid/projects: what it sends and what it answers", async () => {
    const out = await createProject(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "p1" } as any);
    fits(out, createProjectContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/workspaces/fake-clockify-workspaceid/projects");
    expect(req.body).toEqual({ name: "Site", isPublic: true });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createProject(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createProjectContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [logTime, { start: "2026-12-24T10:00:00Z", end: "2026-12-24T11:00:00Z", projectId: "p1" }, logTimeContract, "/v1/workspaces/fake-clockify-workspaceid/time-entries"],
  [listEntries, { userId: "u1", from: "2026-12-01T00:00:00Z" }, listEntriesContract, "/v1/workspaces/fake-clockify-workspaceid/user/u1/time-entries"],
  [listProjects, { archived: false }, listProjectsContract, "/v1/workspaces/fake-clockify-workspaceid/projects"],
  [createProject, { name: "Site", public: true }, createProjectContract, "/v1/workspaces/fake-clockify-workspaceid/projects"],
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
    const e: any = await run(input, ctx({ connections: { clockify: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
