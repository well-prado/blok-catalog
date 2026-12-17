// github/create-issue@1 against the fake GitHub API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { FAKE_TOKEN, OWNER, REPO, startFakeGitHub } from "../fake/server";
import contract from "../nodes/v1/github/create-issue/create-issue.contract.json";
import execute from "../nodes/v1/github/create-issue/create-issue";
import { failure, fits } from "./contract";

const fake = startFakeGitHub();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  stepKey: "run_1:issue",
  attempt: 1,
  stepStarts: 1,
  connections: { github: { token: FAKE_TOKEN, apiBase: fake.url } },
  ...over,
});
const at = { owner: OWNER, repo: REPO };

test("opens the issue once, with the documented headers, and answers its number and page", async () => {
  const out = await execute({ ...at, title: "Broken", body: "steps", labels: ["bug"], assignees: ["ada"] }, ctx());
  fits(out, contract.output);
  expect(out).toEqual({ status: "created", number: 1, id: 1001, url: `https://github.com/${OWNER}/${REPO}/issues/1` });
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({
    method: "POST",
    path: `/repos/${OWNER}/${REPO}/issues`,
    body: { title: "Broken", body: "steps", labels: ["bug"], assignees: ["ada"] },
  });
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  expect(req.headers.get("accept")).toBe("application/vnd.github+json");
  expect(req.headers.get("x-github-api-version")).toBe("2022-11-28");
});

test("a step that started before opens nothing and answers maybe_created", async () => {
  expect(await execute({ ...at, title: "Broken" }, ctx({ stepStarts: 2, attempt: 2 }))).toEqual({ status: "maybe_created" });
  expect(fake.requests).toHaveLength(0);
});

test("an unknown repository (or one the token cannot see): github_not_found", async () => {
  expect((await failure(execute({ owner: OWNER, repo: "nope", title: "x" }, ctx()), contract, FAKE_TOKEN)).code).toBe("github_not_found");
});

test("a 422 Validation Failed: github_refused, naming the field", async () => {
  const e = await failure(execute({ ...at, title: "" }, ctx()), contract, FAKE_TOKEN);
  expect(e).toMatchObject({ code: "github_refused", message: "Validation Failed: title missing_field" });
});

test("issues turned off (410 Gone): github_refused", async () => {
  fake.script({ path: "/repos/*/*/issues", status: 410, body: { message: "Issues are disabled for this repo", status: "410" } });
  expect((await failure(execute({ ...at, title: "x" }, ctx()), contract, FAKE_TOKEN)).code).toBe("github_refused");
});

test("a dropped connection: github_unreachable, and the issue may have been created", async () => {
  fake.script({ path: "/repos/*/*/issues", drop: true });
  const e = await failure(execute({ ...at, title: "x" }, ctx()), contract, FAKE_TOKEN);
  expect(e.code).toBe("github_unreachable");
  expect(e.message).toContain("may have been created");
});
