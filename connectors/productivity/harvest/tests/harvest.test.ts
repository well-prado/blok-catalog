// The harvest nodes against the fake Harvest: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createTimeEntry from "../nodes/v1/harvest/create-time-entry/create-time-entry";
import createTimeEntryContract from "../nodes/v1/harvest/create-time-entry/create-time-entry.contract.json";
import listTimeEntries from "../nodes/v1/harvest/list-time-entries/list-time-entries";
import listTimeEntriesContract from "../nodes/v1/harvest/list-time-entries/list-time-entries.contract.json";
import listProjects from "../nodes/v1/harvest/list-projects/list-projects";
import listProjectsContract from "../nodes/v1/harvest/list-projects/list-projects.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-harvest-accesstoken", accountId: "fake-harvest-accountid", userAgent: "fake-harvest-useragent" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { harvest: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("harvest/create-time-entry@1", () => {
  const input = { projectId: 2, taskId: 3, date: "2026-01-05", hours: 1.5, notes: "Docs" };

  test("POST /time_entries: what it sends and what it answers", async () => {
    const out = await createTimeEntry(input as any, ctx());
    expect(out).toEqual({ status: "created", entry: { id: 636718192, date: "2026-01-05", hours: 1.5, project: "Site", task: "Writing", user: "Ada", notes: "Docs", running: false } } as any);
    fits(out, createTimeEntryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/time_entries");
    expect(req.body).toEqual({ project_id: 2, task_id: 3, spent_date: "2026-01-05", hours: 1.5, notes: "Docs" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createTimeEntry(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createTimeEntryContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("harvest/list-time-entries@1", () => {
  const input = { from: "2026-01-01" };

  test("GET /time_entries: what it sends and what it answers", async () => {
    const out = await listTimeEntries(input as any, ctx());
    expect(out).toEqual({ entries: [ { id: 636718192, date: "2026-01-05", hours: 1.5, project: "Site", task: "Writing", user: "Ada", notes: "Docs", running: false } ], total: 1, more: false } as any);
    fits(out, listTimeEntriesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/time_entries");
    expect(Object.fromEntries(req.query)).toEqual({ from: "2026-01-01", per_page: "100" });
  });
});

describe("harvest/list-projects@1", () => {
  const input = { active: true };

  test("GET /projects: what it sends and what it answers", async () => {
    const out = await listProjects(input as any, ctx());
    expect(out).toEqual({ projects: [ { id: 2, name: "Site", code: "", client: "Acme", active: true } ], more: false } as any);
    fits(out, listProjectsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/projects");
    expect(Object.fromEntries(req.query)).toEqual({ is_active: "true", per_page: "100" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createTimeEntry, { projectId: 2, taskId: 3, date: "2026-01-05", hours: 1.5, notes: "Docs" }, createTimeEntryContract, "/time_entries"],
  [listTimeEntries, { from: "2026-01-01" }, listTimeEntriesContract, "/time_entries"],
  [listProjects, { active: true }, listProjectsContract, "/projects"],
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
    const e: any = await run(input, ctx({ connections: { harvest: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
