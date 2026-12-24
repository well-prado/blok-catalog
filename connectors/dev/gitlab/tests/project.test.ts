// The gitlab nodes against the fake GitLab: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/project";
import getIssue from "../nodes/v1/gitlab/get-issue/get-issue";
import getIssueContract from "../nodes/v1/gitlab/get-issue/get-issue.contract.json";
import listIssues from "../nodes/v1/gitlab/list-issues/list-issues";
import listIssuesContract from "../nodes/v1/gitlab/list-issues/list-issues.contract.json";
import updateIssue from "../nodes/v1/gitlab/update-issue/update-issue";
import updateIssueContract from "../nodes/v1/gitlab/update-issue/update-issue.contract.json";
import createMergeRequest from "../nodes/v1/gitlab/create-merge-request/create-merge-request";
import createMergeRequestContract from "../nodes/v1/gitlab/create-merge-request/create-merge-request.contract.json";
import listMergeRequests from "../nodes/v1/gitlab/list-merge-requests/list-merge-requests";
import listMergeRequestsContract from "../nodes/v1/gitlab/list-merge-requests/list-merge-requests.contract.json";
import getFile from "../nodes/v1/gitlab/get-file/get-file";
import getFileContract from "../nodes/v1/gitlab/get-file/get-file.contract.json";
import commitFiles from "../nodes/v1/gitlab/commit-files/commit-files";
import commitFilesContract from "../nodes/v1/gitlab/commit-files/commit-files.contract.json";
import createRelease from "../nodes/v1/gitlab/create-release/create-release";
import createReleaseContract from "../nodes/v1/gitlab/create-release/create-release.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-gitlab-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { gitlab: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("gitlab/get-issue@1", () => {
  const input = { project: "acme/app", iid: 3 };

  test("GET /api/v4/projects/acme%2Fapp/issues/3: what it sends and what it answers", async () => {
    const out = await getIssue(input as any, ctx());
    expect(out).toEqual({ iid: 3, title: "Bug", description: "", state: "opened", labels: [ "bug" ], assignees: [ "ada" ], author: "bob", dueDate: null, url: "https://gitlab.com/x/3", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z" } as any);
    fits(out, getIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v4/projects/acme%2Fapp/issues/3");
  });
});

describe("gitlab/list-issues@1", () => {
  const input = { project: "acme/app", labels: [ "bug" ] };

  test("GET /api/v4/projects/acme%2Fapp/issues: what it sends and what it answers", async () => {
    const out = await listIssues(input as any, ctx());
    expect(out).toEqual({ issues: [ { iid: 3, title: "Bug", description: "", state: "opened", labels: [ "bug" ], assignees: [ "ada" ], author: "bob", dueDate: null, url: "https://gitlab.com/x/3", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z" } ], nextPage: 2 } as any);
    fits(out, listIssuesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v4/projects/acme%2Fapp/issues");
    expect(Object.fromEntries(req.query)).toEqual({ state: "opened", labels: "bug", order_by: "updated_at", page: "1", per_page: "20" });
  });
});

describe("gitlab/update-issue@1", () => {
  const input = { project: "acme/app", iid: 3, state: "close", addLabels: [ "done" ] };

  test("PUT /api/v4/projects/acme%2Fapp/issues/3: what it sends and what it answers", async () => {
    const out = await updateIssue(input as any, ctx());
    expect(out).toEqual({ iid: 3, title: "Bug", description: "", state: "opened", labels: [ "bug" ], assignees: [ "ada" ], author: "bob", dueDate: null, url: "https://gitlab.com/x/3", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z" } as any);
    fits(out, updateIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/v4/projects/acme%2Fapp/issues/3");
    expect(req.body).toEqual({ state_event: "close", add_labels: "done" });
  });
});

describe("gitlab/create-merge-request@1", () => {
  const input = { project: "acme/app", title: "Fix", sourceBranch: "fix", targetBranch: "main" };

  test("POST /api/v4/projects/acme%2Fapp/merge_requests: what it sends and what it answers", async () => {
    const out = await createMergeRequest(input as any, ctx());
    expect(out).toEqual({ iid: 5, url: "https://gitlab.com/x/mr/5" } as any);
    fits(out, createMergeRequestContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v4/projects/acme%2Fapp/merge_requests");
    expect(req.body).toEqual({ title: "Fix", source_branch: "fix", target_branch: "main" });
  });
});

describe("gitlab/list-merge-requests@1", () => {
  const input = { project: "acme/app" };

  test("GET /api/v4/projects/acme%2Fapp/merge_requests: what it sends and what it answers", async () => {
    const out = await listMergeRequests(input as any, ctx());
    expect(out).toEqual({ mergeRequests: [ { iid: 5, title: "Fix", state: "opened", draft: false, sourceBranch: "fix", targetBranch: "main", author: "ada", url: "https://gitlab.com/x/mr/5", updatedAt: "2026-12-02T00:00:00Z" } ], nextPage: 2 } as any);
    fits(out, listMergeRequestsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v4/projects/acme%2Fapp/merge_requests");
    expect(Object.fromEntries(req.query)).toEqual({ state: "opened", order_by: "updated_at", page: "1", per_page: "20" });
  });
});

describe("gitlab/get-file@1", () => {
  const input = { project: "acme/app", path: "docs/a.md" };

  test("GET /api/v4/projects/acme%2Fapp/repository/files/docs%2Fa.md: what it sends and what it answers", async () => {
    const out = await getFile(input as any, ctx());
    expect(out).toEqual({ contentBase64: "SGk=", text: "Hi", size: 2, lastCommitId: "abc" } as any);
    fits(out, getFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v4/projects/acme%2Fapp/repository/files/docs%2Fa.md");
    expect(Object.fromEntries(req.query)).toEqual({ ref: "HEAD" });
  });
});

describe("gitlab/commit-files@1", () => {
  const input = { project: "acme/app", branch: "main", message: "docs", files: [ { action: "create", path: "a.md", text: "Hi" } ] };

  test("POST /api/v4/projects/acme%2Fapp/repository/commits: what it sends and what it answers", async () => {
    const out = await commitFiles(input as any, ctx());
    expect(out).toEqual({ status: "committed", commitId: "abc", url: "https://gitlab.com/x/c/abc" } as any);
    fits(out, commitFilesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v4/projects/acme%2Fapp/repository/commits");
    expect(req.body).toEqual({ branch: "main", commit_message: "docs", actions: [ { action: "create", file_path: "a.md", content: "Hi" } ] });
  });

  test("a step that has started before sends nothing: maybe_committed", async () => {
    const out = await commitFiles(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_committed");
    fits(out, commitFilesContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("gitlab/create-release@1", () => {
  const input = { project: "acme/app", tag: "v1", ref: "main" };

  test("POST /api/v4/projects/acme%2Fapp/releases: what it sends and what it answers", async () => {
    const out = await createRelease(input as any, ctx());
    expect(out).toEqual({ url: "https://gitlab.com/x/r/v1" } as any);
    fits(out, createReleaseContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v4/projects/acme%2Fapp/releases");
    expect(req.body).toEqual({ tag_name: "v1", ref: "main" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getIssue, { project: "acme/app", iid: 3 }, getIssueContract, "/api/v4/projects/acme%2Fapp/issues/3"],
  [listIssues, { project: "acme/app", labels: [ "bug" ] }, listIssuesContract, "/api/v4/projects/acme%2Fapp/issues"],
  [updateIssue, { project: "acme/app", iid: 3, state: "close", addLabels: [ "done" ] }, updateIssueContract, "/api/v4/projects/acme%2Fapp/issues/3"],
  [createMergeRequest, { project: "acme/app", title: "Fix", sourceBranch: "fix", targetBranch: "main" }, createMergeRequestContract, "/api/v4/projects/acme%2Fapp/merge_requests"],
  [listMergeRequests, { project: "acme/app" }, listMergeRequestsContract, "/api/v4/projects/acme%2Fapp/merge_requests"],
  [getFile, { project: "acme/app", path: "docs/a.md" }, getFileContract, "/api/v4/projects/acme%2Fapp/repository/files/docs%2Fa.md"],
  [commitFiles, { project: "acme/app", branch: "main", message: "docs", files: [ { action: "create", path: "a.md", text: "Hi" } ] }, commitFilesContract, "/api/v4/projects/acme%2Fapp/repository/commits"],
  [createRelease, { project: "acme/app", tag: "v1", ref: "main" }, createReleaseContract, "/api/v4/projects/acme%2Fapp/releases"],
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
    const e: any = await run(input, ctx({ connections: { gitlab: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
