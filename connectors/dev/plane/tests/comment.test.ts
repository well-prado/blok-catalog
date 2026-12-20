// plane/comment@1 against the fake Plane: one test per behaviour the contract promises.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { FAKE_KEY, PROJECT, WORKSPACE, startFakePlane } from "../fake/server";
import contract from "../nodes/v1/plane/comment/comment.contract.json";
import execute from "../nodes/v1/plane/comment/comment";
import { failure, fits } from "./contract";

const fake = startFakePlane();
const ISSUE = fake.seedIssue();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

let k = 0;
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: `run_1:comment:${++k}`, attempt: 1, stepStarts: 1, connections: { plane: { apiKey: FAKE_KEY, apiBase: fake.url } }, ...over });
const comment = { workspaceSlug: WORKSPACE, projectId: PROJECT, issueId: ISSUE, text: "Deployed in <v2>." };

test("comments with X-API-Key, the text as escaped HTML, the step key as external_id", async () => {
  const c = ctx();
  const out = await execute({ ...comment, access: "EXTERNAL" }, c);
  expect(out).toEqual({ status: "created", id: expect.any(String), externalId: c.stepKey });
  fits(out, contract.output);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: `/api/v1/workspaces/${WORKSPACE}/projects/${PROJECT}/issues/${ISSUE}/comments/` });
  expect(r.headers.get("x-api-key")).toBe(FAKE_KEY);
  expect(r.body).toEqual({ comment_html: "<p>Deployed in &lt;v2&gt;.</p>", access: "EXTERNAL", external_id: c.stepKey, external_source: "blok" });
});

test("a replayed step answers existing with the first comment's id", async () => {
  const c = ctx();
  const first = await execute(comment, c);
  expect(await execute(comment, { ...c, stepStarts: 2 })).toEqual({ status: "existing", id: first.id, externalId: c.stepKey });
});

test("commentHtml is sent as is", async () => {
  await execute({ ...comment, text: undefined, commentHtml: "<p><b>done</b></p>" }, ctx());
  expect(fake.requests[0]!.body.comment_html).toBe("<p><b>done</b></p>");
});

test("no text: invalid_input before any call", async () => {
  expect((await failure(execute({ ...comment, text: " " }, ctx()), contract, FAKE_KEY)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("an unknown issue: not_found", async () => {
  const e = await failure(execute({ ...comment, issueId: PROJECT }, ctx()), contract, FAKE_KEY);
  expect(e).toMatchObject({ code: "not_found", message: "Issue not found" });
});
