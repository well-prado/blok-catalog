// The github nodes against the fake GitHub: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/repo";
import getIssue from "../nodes/v1/github/get-issue/get-issue";
import getIssueContract from "../nodes/v1/github/get-issue/get-issue.contract.json";
import listIssues from "../nodes/v1/github/list-issues/list-issues";
import listIssuesContract from "../nodes/v1/github/list-issues/list-issues.contract.json";
import updateIssue from "../nodes/v1/github/update-issue/update-issue";
import updateIssueContract from "../nodes/v1/github/update-issue/update-issue.contract.json";
import searchIssues from "../nodes/v1/github/search-issues/search-issues";
import searchIssuesContract from "../nodes/v1/github/search-issues/search-issues.contract.json";
import getFile from "../nodes/v1/github/get-file/get-file";
import getFileContract from "../nodes/v1/github/get-file/get-file.contract.json";
import putFile from "../nodes/v1/github/put-file/put-file";
import putFileContract from "../nodes/v1/github/put-file/put-file.contract.json";
import deleteFile from "../nodes/v1/github/delete-file/delete-file";
import deleteFileContract from "../nodes/v1/github/delete-file/delete-file.contract.json";
import listPullRequests from "../nodes/v1/github/list-pull-requests/list-pull-requests";
import listPullRequestsContract from "../nodes/v1/github/list-pull-requests/list-pull-requests.contract.json";
import createPullRequest from "../nodes/v1/github/create-pull-request/create-pull-request";
import createPullRequestContract from "../nodes/v1/github/create-pull-request/create-pull-request.contract.json";
import listCommits from "../nodes/v1/github/list-commits/list-commits";
import listCommitsContract from "../nodes/v1/github/list-commits/list-commits.contract.json";
import listReleases from "../nodes/v1/github/list-releases/list-releases";
import listReleasesContract from "../nodes/v1/github/list-releases/list-releases.contract.json";
import createRelease from "../nodes/v1/github/create-release/create-release";
import createReleaseContract from "../nodes/v1/github/create-release/create-release.contract.json";
import getRepo from "../nodes/v1/github/get-repo/get-repo";
import getRepoContract from "../nodes/v1/github/get-repo/get-repo.contract.json";
import { failure, fits } from "./failures";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-github-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { github: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("github/get-issue@1", () => {
  const input = { owner: "ada", repo: "shop", number: 7 };

  test("GET /repos/ada/shop/issues/7: what it sends and what it answers", async () => {
    const out = await getIssue(input as any, ctx());
    expect(out).toEqual({ issue: { number: 7, title: "It breaks", state: "open", body: "Steps", author: "ada", labels: [ "bug" ], assignees: [ "bob" ], isPullRequest: false, comments: 2, url: "https://github.com/ada/shop/issues/7", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", closedAt: null } } as any);
    fits(out, getIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/repos/ada/shop/issues/7");
  });

  test("a spent rate limit comes as 403 and says when it is back", async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 60);
    fake.script({ path: "/repos/ada/shop/issues/7", status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset }, body: refusal(403, "API rate limit exceeded for user") });
    const e: any = await failure(getIssue(input, ctx()), getIssueContract, conn);
    expect(e.code).toBe("rate_limited");
    expect(e.retryAfterMs).toBeGreaterThan(50_000);
  });
});

describe("github/list-issues@1", () => {
  const input = { owner: "ada", repo: "shop", labels: [ "bug", "p1" ], perPage: 50 };

  test("GET /repos/ada/shop/issues: what it sends and what it answers", async () => {
    const out = await listIssues(input as any, ctx());
    expect(out).toEqual({ issues: [ { number: 7, title: "It breaks", state: "open", body: "Steps", author: "ada", labels: [ "bug" ], assignees: [ "bob" ], isPullRequest: false, comments: 2, url: "https://github.com/ada/shop/issues/7", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", closedAt: null } ], hasMore: true } as any);
    fits(out, listIssuesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/repos/ada/shop/issues");
    expect(Object.fromEntries(req.query)).toEqual({ labels: "bug,p1", per_page: "50" });
  });
});

describe("github/update-issue@1", () => {
  const input = { owner: "ada", repo: "shop", number: 7, state: "closed", stateReason: "completed" };

  test("PATCH /repos/ada/shop/issues/7: what it sends and what it answers", async () => {
    const out = await updateIssue(input as any, ctx());
    expect(out).toEqual({ issue: { number: 7, title: "It breaks", state: "open", body: "Steps", author: "ada", labels: [ "bug" ], assignees: [ "bob" ], isPullRequest: false, comments: 2, url: "https://github.com/ada/shop/issues/7", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", closedAt: null } } as any);
    fits(out, updateIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/repos/ada/shop/issues/7");
    expect(req.body).toEqual({ state: "closed", state_reason: "completed" });
  });
});

describe("github/search-issues@1", () => {
  const input = { query: "repo:ada/shop is:open crash", sort: "updated" };

  test("GET /search/issues: what it sends and what it answers", async () => {
    const out = await searchIssues(input as any, ctx());
    expect(out).toEqual({ total: 1, issues: [ { number: 7, title: "It breaks", state: "open", body: "Steps", author: "ada", labels: [ "bug" ], assignees: [ "bob" ], isPullRequest: false, comments: 2, url: "https://github.com/ada/shop/issues/7", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", closedAt: null } ] } as any);
    fits(out, searchIssuesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/search/issues");
    expect(Object.fromEntries(req.query)).toEqual({ q: "repo:ada/shop is:open crash", sort: "updated" });
  });
});

describe("github/get-file@1", () => {
  const input = { owner: "ada", repo: "shop", path: "docs/a b.md", ref: "dev" };

  test("GET /repos/ada/shop/contents/docs/a%20b.md: what it sends and what it answers", async () => {
    const out = await getFile(input as any, ctx());
    expect(out).toEqual({ path: "docs/a b.md", sha: "s1", size: 5, encoding: "text", content: "olé", url: "https://github.com/x" } as any);
    fits(out, getFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/repos/ada/shop/contents/docs/a%20b.md");
    expect(Object.fromEntries(req.query)).toEqual({ ref: "dev" });
  });

  test("a folder: invalid_input", async () => {
    fake.script({ path: "/repos/ada/shop/contents/docs/a%20b.md", status: 200, body: [] });
    expect((await failure(getFile(input, ctx()), getFileContract, conn)).code).toBe("invalid_input");
  });
});

describe("github/put-file@1", () => {
  const input = { owner: "ada", repo: "shop", path: "a.txt", content: "hi", message: "Say hi" };

  test("PUT /repos/ada/shop/contents/a.txt: what it sends and what it answers", async () => {
    const out = await putFile(input as any, ctx());
    expect(out).toEqual({ changed: true, sha: "new", commit: "c1" } as any);
    fits(out, putFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/repos/ada/shop/contents/a.txt");
    expect(req.body).toEqual({ message: "Say hi", content: "aGk=", sha: "old" });
  });

  test("the same bytes: no commit", async () => {
    fake.script({ path: "/repos/ada/shop/contents/a.txt", status: 200, body: { type: "file", sha: "32f95c0d1244a78b2be1bab8de17906fabb2c4a8" } });
    expect(await putFile(input, ctx())).toEqual({ changed: false, sha: "32f95c0d1244a78b2be1bab8de17906fabb2c4a8", commit: null });
    expect(fake.requests).toHaveLength(1);
  });

  test("a new file goes with no sha", async () => {
    fake.script({ path: "/repos/ada/shop/contents/a.txt", status: 404, body: refusal(404, "Not Found") });
    await putFile(input, ctx());
    expect(fake.requests[1]!.body).toEqual({ message: "Say hi", content: "aGk=" });
  });
});

describe("github/delete-file@1", () => {
  const input = { owner: "ada", repo: "shop", path: "b.txt", message: "Drop it" };

  test("DELETE /repos/ada/shop/contents/b.txt: what it sends and what it answers", async () => {
    const out = await deleteFile(input as any, ctx());
    expect(out).toEqual({ deleted: true, commit: "c2" } as any);
    fits(out, deleteFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/repos/ada/shop/contents/b.txt");
    expect(req.body).toEqual({ message: "Drop it", sha: "old" });
  });
});

describe("github/list-pull-requests@1", () => {
  const input = { owner: "ada", repo: "shop", base: "main" };

  test("GET /repos/ada/shop/pulls: what it sends and what it answers", async () => {
    const out = await listPullRequests(input as any, ctx());
    expect(out).toEqual({ pullRequests: [ { number: 9, title: "Fix it", state: "open", draft: false, merged: false, body: "Why", author: "ada", head: "fix", headSha: "abc", base: "main", url: "https://github.com/ada/shop/pull/9", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z" } ], hasMore: false } as any);
    fits(out, listPullRequestsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/repos/ada/shop/pulls");
    expect(Object.fromEntries(req.query)).toEqual({ base: "main" });
  });
});

describe("github/create-pull-request@1", () => {
  const input = { owner: "ada", repo: "shop", title: "Fix it", head: "fix", base: "main", body: "Why" };

  test("POST /repos/ada/shop/pulls: what it sends and what it answers", async () => {
    const out = await createPullRequest(input as any, ctx());
    expect(out).toEqual({ status: "created", number: 9, url: "https://github.com/ada/shop/pull/9" } as any);
    fits(out, createPullRequestContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/repos/ada/shop/pulls");
    expect(req.body).toEqual({ title: "Fix it", head: "fix", base: "main", body: "Why" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createPullRequest(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createPullRequestContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("one already open: conflict", async () => {
    fake.script({ path: "/repos/ada/shop/pulls", status: 422, body: { message: "Validation Failed", errors: [{ message: "A pull request already exists for ada:fix." }] } });
    expect((await failure(createPullRequest(input, ctx()), createPullRequestContract, conn)).code).toBe("conflict");
  });
});

describe("github/list-commits@1", () => {
  const input = { owner: "ada", repo: "shop", ref: "dev" };

  test("GET /repos/ada/shop/commits: what it sends and what it answers", async () => {
    const out = await listCommits(input as any, ctx());
    expect(out).toEqual({ commits: [ { sha: "abc", message: "Fix", author: "Ada", date: "2026-12-01T00:00:00Z", url: "https://github.com/c" } ], hasMore: false } as any);
    fits(out, listCommitsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/repos/ada/shop/commits");
    expect(Object.fromEntries(req.query)).toEqual({ sha: "dev" });
  });
});

describe("github/list-releases@1", () => {
  const input = { owner: "ada", repo: "shop", perPage: 1 };

  test("GET /repos/ada/shop/releases: what it sends and what it answers", async () => {
    const out = await listReleases(input as any, ctx());
    expect(out).toEqual({ releases: [ { id: 5, tag: "v1", name: "One", body: "Notes", draft: false, prerelease: false, url: "https://github.com/ada/shop/releases/tag/v1", publishedAt: "2026-12-01T00:00:00Z", assets: [ { name: "a.zip", size: 3, url: "https://github.com/a.zip" } ] } ], hasMore: false } as any);
    fits(out, listReleasesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/repos/ada/shop/releases");
    expect(Object.fromEntries(req.query)).toEqual({ per_page: "1" });
  });
});

describe("github/create-release@1", () => {
  const input = { owner: "ada", repo: "shop", tag: "v1", generateNotes: true };

  test("POST /repos/ada/shop/releases: what it sends and what it answers", async () => {
    const out = await createRelease(input as any, ctx());
    expect(out).toEqual({ status: "created", releaseId: 5, url: "https://github.com/ada/shop/releases/tag/v1" } as any);
    fits(out, createReleaseContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/repos/ada/shop/releases");
    expect(req.body).toEqual({ tag_name: "v1", generate_release_notes: true });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createRelease(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createReleaseContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a tag already released: conflict", async () => {
    fake.script({ path: "/repos/ada/shop/releases", status: 422, body: { message: "Validation Failed", errors: [{ resource: "Release", code: "already_exists", field: "tag_name" }] } });
    expect((await failure(createRelease(input, ctx()), createReleaseContract, conn)).code).toBe("conflict");
  });
});

describe("github/get-repo@1", () => {
  const input = { owner: "ada", repo: "shop" };

  test("GET /repos/ada/shop: what it sends and what it answers", async () => {
    const out = await getRepo(input as any, ctx());
    expect(out).toEqual({ fullName: "ada/shop", description: null, private: true, archived: false, defaultBranch: "main", language: "Rust", topics: [ "cli" ], stars: 3, forks: 1, openIssues: 2, url: "https://github.com/ada/shop", pushedAt: "2026-12-01T00:00:00Z" } as any);
    fits(out, getRepoContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/repos/ada/shop");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getIssue, { owner: "ada", repo: "shop", number: 7 }, getIssueContract, "/repos/ada/shop/issues/7"],
  [listIssues, { owner: "ada", repo: "shop", labels: [ "bug", "p1" ], perPage: 50 }, listIssuesContract, "/repos/ada/shop/issues"],
  [updateIssue, { owner: "ada", repo: "shop", number: 7, state: "closed", stateReason: "completed" }, updateIssueContract, "/repos/ada/shop/issues/7"],
  [searchIssues, { query: "repo:ada/shop is:open crash", sort: "updated" }, searchIssuesContract, "/search/issues"],
  [getFile, { owner: "ada", repo: "shop", path: "docs/a b.md", ref: "dev" }, getFileContract, "/repos/ada/shop/contents/docs/a%20b.md"],
  [putFile, { owner: "ada", repo: "shop", path: "a.txt", content: "hi", message: "Say hi" }, putFileContract, "/repos/ada/shop/contents/a.txt"],
  [deleteFile, { owner: "ada", repo: "shop", path: "b.txt", message: "Drop it" }, deleteFileContract, "/repos/ada/shop/contents/b.txt"],
  [listPullRequests, { owner: "ada", repo: "shop", base: "main" }, listPullRequestsContract, "/repos/ada/shop/pulls"],
  [createPullRequest, { owner: "ada", repo: "shop", title: "Fix it", head: "fix", base: "main", body: "Why" }, createPullRequestContract, "/repos/ada/shop/pulls"],
  [listCommits, { owner: "ada", repo: "shop", ref: "dev" }, listCommitsContract, "/repos/ada/shop/commits"],
  [listReleases, { owner: "ada", repo: "shop", perPage: 1 }, listReleasesContract, "/repos/ada/shop/releases"],
  [createRelease, { owner: "ada", repo: "shop", tag: "v1", generateNotes: true }, createReleaseContract, "/repos/ada/shop/releases"],
  [getRepo, { owner: "ada", repo: "shop" }, getRepoContract, "/repos/ada/shop"],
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
    if (status === 404 && ["github/put-file@1","github/delete-file@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { github: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
