// plane/set-state@1 against the fake Plane: one test per behaviour the contract promises.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { FAKE_KEY, PROJECT, STATES, WORKSPACE, startFakePlane } from "../fake/server";
import contract from "../nodes/v1/plane/set-state/set-state.contract.json";
import execute from "../nodes/v1/plane/set-state/set-state";
import { failure, fits } from "./contract";

const fake = startFakePlane();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

let k = 0;
const conn = (over: Record<string, unknown> = {}) => ({ plane: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: `run_1:state:${++k}`, attempt: 1, stepStarts: 1, connections: conn(), ...over });
const base = (issueId: string) => ({ workspaceSlug: WORKSPACE, projectId: PROJECT, issueId });

test("moves an issue by state name (In Progress, then Done) with X-API-Key", async () => {
  const issueId = fake.seedIssue();
  const out = await execute({ ...base(issueId), state: "In Progress" }, ctx());
  expect(out).toEqual({ status: "updated", id: issueId, stateId: STATES[2].id, state: "In Progress" });
  fits(out, contract.output);
  expect(fake.getIssue(issueId)?.state).toBe(STATES[2].id);

  const patch = fake.requestsTo(`/api/v1/workspaces/${WORKSPACE}/projects/${PROJECT}/issues/${issueId}/`, "PATCH");
  expect(patch).toHaveLength(1);
  expect(patch[0]!.headers.get("x-api-key")).toBe(FAKE_KEY);
  expect(patch[0]!.body).toEqual({ state: STATES[2].id });

  const done = await execute({ ...base(issueId), state: "Done" }, ctx());
  expect(done).toEqual({ status: "updated", id: issueId, stateId: STATES[3].id, state: "Done" });
  fits(done, contract.output);
  expect(fake.getIssue(issueId)?.state).toBe(STATES[3].id);
});

test("matches state name case-insensitively and trims whitespace", async () => {
  const issueId = fake.seedIssue();
  const out = await execute({ ...base(issueId), state: "  in progress  " }, ctx());
  expect(out).toEqual({ status: "updated", id: issueId, stateId: STATES[2].id, state: "In Progress" });
  fits(out, contract.output);
});

test("accepts a state UUID directly and answers its canonical name", async () => {
  const issueId = fake.seedIssue();
  const out = await execute({ ...base(issueId), state: STATES[3].id }, ctx());
  expect(out).toEqual({ status: "updated", id: issueId, stateId: STATES[3].id, state: "Done" });
  fits(out, contract.output);
});

test("repeating the call does not send a second PATCH and answers unchanged", async () => {
  const issueId = fake.seedIssue();
  const c = ctx();
  const first = await execute({ ...base(issueId), state: "Done" }, c);
  expect(first.status).toBe("updated");

  const again = await execute({ ...base(issueId), state: "Done" }, { ...c, attempt: 2, stepStarts: 2 });
  expect(again).toEqual({ status: "unchanged", id: issueId, stateId: STATES[3].id, state: "Done" });
  fits(again, contract.output);
  expect(fake.requestsTo(`/api/v1/workspaces/${WORKSPACE}/projects/${PROJECT}/issues/${issueId}/`, "PATCH")).toHaveLength(1);
});

test("an issue already in the target state answers unchanged without PATCH", async () => {
  const issueId = fake.seedIssue(STATES[3].id);
  const out = await execute({ ...base(issueId), state: "Done" }, ctx());
  expect(out).toEqual({ status: "unchanged", id: issueId, stateId: STATES[3].id, state: "Done" });
  fits(out, contract.output);
  expect(fake.requestsTo(`/api/v1/workspaces/${WORKSPACE}/projects/${PROJECT}/issues/${issueId}/`, "PATCH")).toHaveLength(0);
});

test("follows paginated project states when resolving a state name", async () => {
  const issueId = fake.seedIssue();
  fake.script(
    {
      method: "GET",
      path: "/api/v1/workspaces/*/projects/*/states/",
      status: 200,
      body: { results: [STATES[0], STATES[1]], next_page_results: true, next_cursor: "2:1:0" },
    },
    {
      method: "GET",
      path: "/api/v1/workspaces/*/projects/*/states/",
      status: 200,
      body: { results: [STATES[2], STATES[3]], next_page_results: false, next_cursor: null },
    },
  );
  const out = await execute({ ...base(issueId), state: "Done" }, ctx());
  expect(out).toEqual({ status: "updated", id: issueId, stateId: STATES[3].id, state: "Done" });
  const gets = fake.requestsTo(`/api/v1/workspaces/${WORKSPACE}/projects/${PROJECT}/states/`, "GET");
  expect(gets).toHaveLength(2);
  expect(gets[1]!.query.get("cursor")).toBe("2:1:0");
});

test("an unknown state name: not_found listing the project's existing states, no PATCH sent", async () => {
  const issueId = fake.seedIssue();
  const e = await failure(execute({ ...base(issueId), state: "Shipped" }, ctx()), contract, FAKE_KEY);
  expect(e.code).toBe("not_found");
  expect(e.message).toContain("Shipped");
  for (const s of STATES) expect(e.message).toContain(s.name);
  expect(fake.requestsTo(`/api/v1/workspaces/${WORKSPACE}/projects/${PROJECT}/issues/${issueId}/`, "PATCH")).toHaveLength(0);
});

test("an unknown state UUID: not_found listing existing states", async () => {
  const issueId = fake.seedIssue();
  const missingUuid = "99999999-1111-4222-8333-000000000099";
  const e = await failure(execute({ ...base(issueId), state: missingUuid }, ctx()), contract, FAKE_KEY);
  expect(e.code).toBe("not_found");
  expect(e.message).toContain(missingUuid);
  expect(e.message).toContain("Done");
});

test("an unknown issue: not_found, no PATCH sent", async () => {
  const e = await failure(execute({ ...base(PROJECT), state: "Done" }, ctx()), contract, FAKE_KEY);
  expect(e).toMatchObject({ code: "not_found", message: "Issue not found" });
  expect(fake.requestsTo(`/api/v1/workspaces/${WORKSPACE}/projects/${PROJECT}/issues/${PROJECT}/`, "PATCH")).toHaveLength(0);
});

test("an unknown project: not_found", async () => {
  const issueId = fake.seedIssue();
  const e = await failure(execute({ workspaceSlug: WORKSPACE, projectId: STATES[0].id, issueId, state: "Done" }, ctx()), contract, FAKE_KEY);
  expect(e).toMatchObject({ code: "not_found", message: "Project not found" });
});

test("no permission on reading states or patching issue: forbidden", async () => {
  const issueId = fake.seedIssue();
  fake.script({ method: "GET", path: "/api/v1/workspaces/*/projects/*/states/", status: 403, body: { detail: "You do not have permission to perform this action." } });
  expect((await failure(execute({ ...base(issueId), state: "Done" }, ctx()), contract, FAKE_KEY)).code).toBe("forbidden");

  fake.script({ method: "PATCH", path: "/api/v1/workspaces/*/projects/*/issues/*/", status: 403, body: { detail: "You do not have permission to perform this action." } });
  expect((await failure(execute({ ...base(issueId), state: "Done" }, ctx()), contract, FAKE_KEY)).code).toBe("forbidden");
});

test("no apiKey: a configuration error, nothing sent", async () => {
  const issueId = fake.seedIssue();
  const e: any = await execute({ ...base(issueId), state: "Done" }, ctx({ connections: { plane: { apiBase: fake.url } } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

test("invalid inputs: invalid_input before any call", async () => {
  const issueId = fake.seedIssue();
  for (const bad of [{ projectId: "CAT" }, { issueId: "CAT-124" }, { workspaceSlug: "a/b" }, { state: "   " }])
    expect((await failure(execute({ ...base(issueId), state: "Done", ...bad }, ctx()), contract, FAKE_KEY)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("400 and 409 from Plane on PATCH: invalid_input and conflict", async () => {
  const issueId = fake.seedIssue();
  fake.script({ method: "PATCH", path: "/api/v1/workspaces/*/projects/*/issues/*/", status: 400, body: { state: ["Invalid state."] } });
  expect(await failure(execute({ ...base(issueId), state: "Done" }, ctx()), contract, FAKE_KEY)).toMatchObject({
    code: "invalid_input",
    message: "state: Invalid state.",
  });

  fake.script({ method: "PATCH", path: "/api/v1/workspaces/*/projects/*/issues/*/", status: 409, body: { error: "Conflict" } });
  expect((await failure(execute({ ...base(issueId), state: "Done" }, ctx()), contract, FAKE_KEY)).code).toBe("conflict");
});
