// github/dispatch-workflow@1 against the fake GitHub API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { FAKE_TOKEN, OWNER, REPO, WORKFLOWS, startFakeGitHub } from "../fake/server";
import contract from "../nodes/v1/github/dispatch-workflow/dispatch-workflow.contract.json";
import execute from "../nodes/v1/github/dispatch-workflow/dispatch-workflow";
import { failure, fits } from "./contract";

const fake = startFakeGitHub();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (stepStarts = 1) => ({ stepKey: "run_1:deploy", attempt: stepStarts, stepStarts, connections: { github: { token: FAKE_TOKEN, apiBase: fake.url } } });
const at = { owner: OWNER, repo: REPO };

test("starts the workflow once on the ref with its inputs (204 No Content)", async () => {
  const out = await execute({ ...at, workflow: "deploy.yml", ref: "main", inputs: { environment: "staging" } }, ctx());
  fits(out, contract.output);
  expect(out).toEqual({ status: "dispatched", workflow: "deploy.yml", ref: "main" });
  expect(fake.requests[0]).toMatchObject({
    method: "POST",
    path: `/repos/${OWNER}/${REPO}/actions/workflows/deploy.yml/dispatches`,
    body: { ref: "main", inputs: { environment: "staging" } },
  });
  expect(fake.dispatches).toEqual([{ workflow: "deploy.yml", ref: "main", inputs: { environment: "staging" } }]);
});

test("a workflow named by its numeric id", async () => {
  const id = String(WORKFLOWS["deploy.yml"]!.id);
  expect(await execute({ ...at, workflow: id, ref: "main" }, ctx())).toMatchObject({ status: "dispatched", workflow: id });
});

test("a step that started before starts nothing and answers maybe_dispatched", async () => {
  expect(await execute({ ...at, workflow: "deploy.yml", ref: "main" }, ctx(2))).toEqual({ status: "maybe_dispatched", workflow: "deploy.yml", ref: "main" });
  expect(fake.requests).toHaveLength(0);
});

test("an unknown workflow: github_not_found", async () => {
  expect((await failure(execute({ ...at, workflow: "nope.yml", ref: "main" }, ctx()), contract, FAKE_TOKEN)).code).toBe("github_not_found");
});

test("422s in GitHub's words: unknown ref, undeclared input, no workflow_dispatch trigger", async () => {
  const cases: [object, string][] = [
    [{ workflow: "deploy.yml", ref: "nope" }, "No ref found for: nope"],
    [{ workflow: "deploy.yml", ref: "main", inputs: { x: "1" } }, 'Unexpected inputs provided: ["x"]'],
    [{ workflow: "ci.yml", ref: "main" }, "Workflow does not have 'workflow_dispatch' trigger"],
  ];
  for (const [input, message] of cases)
    expect(await failure(execute({ ...at, ...(input as any) }, ctx()), contract, FAKE_TOKEN)).toMatchObject({ code: "github_refused", message });
  expect(fake.dispatches).toHaveLength(0);
});
