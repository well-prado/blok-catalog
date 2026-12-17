// github/add-comment@1 against the fake GitHub API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { FAKE_TOKEN, OWNER, REPO, startFakeGitHub } from "../fake/server";
import contract from "../nodes/v1/github/add-comment/add-comment.contract.json";
import execute from "../nodes/v1/github/add-comment/add-comment";
import createIssue from "../nodes/v1/github/create-issue/create-issue";
import { failure, fits } from "./contract";

const fake = startFakeGitHub();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (stepStarts = 1) => ({ stepKey: "run_1:comment", attempt: stepStarts, stepStarts, connections: { github: { token: FAKE_TOKEN, apiBase: fake.url } } });
const at = { owner: OWNER, repo: REPO };

test("comments once on the issue and answers the comment's id and page", async () => {
  const { number } = await createIssue({ ...at, title: "Broken" }, ctx());
  const out = await execute({ ...at, number: number!, body: "on it" }, ctx());
  fits(out, contract.output);
  expect(out).toEqual({ status: "created", commentId: 5001, url: `https://github.com/${OWNER}/${REPO}/issues/1#issuecomment-5001` });
  expect(fake.requestsTo("/repos/*/*/issues/*/comments")[0]).toMatchObject({ method: "POST", path: `/repos/${OWNER}/${REPO}/issues/1/comments`, body: { body: "on it" } });
  expect(fake.issues.get(1)!.comments).toHaveLength(1);
});

test("a step that started before comments nothing and answers maybe_created", async () => {
  expect(await execute({ ...at, number: 1, body: "on it" }, ctx(2))).toEqual({ status: "maybe_created" });
  expect(fake.requests).toHaveLength(0);
});

test("an unknown issue: github_not_found", async () => {
  expect((await failure(execute({ ...at, number: 99, body: "x" }, ctx()), contract, FAKE_TOKEN)).code).toBe("github_not_found");
});

test("an empty body (422): github_refused", async () => {
  await createIssue({ ...at, title: "Broken" }, ctx());
  const e = await failure(execute({ ...at, number: 1, body: "" }, ctx()), contract, FAKE_TOKEN);
  expect(e).toMatchObject({ code: "github_refused", message: "Validation Failed: body missing_field" });
});
