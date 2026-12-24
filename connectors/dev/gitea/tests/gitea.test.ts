// The gitea nodes against the fake Gitea: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createIssue from "../nodes/v1/gitea/create-issue/create-issue";
import createIssueContract from "../nodes/v1/gitea/create-issue/create-issue.contract.json";
import getIssue from "../nodes/v1/gitea/get-issue/get-issue";
import getIssueContract from "../nodes/v1/gitea/get-issue/get-issue.contract.json";
import listIssues from "../nodes/v1/gitea/list-issues/list-issues";
import listIssuesContract from "../nodes/v1/gitea/list-issues/list-issues.contract.json";
import updateIssue from "../nodes/v1/gitea/update-issue/update-issue";
import updateIssueContract from "../nodes/v1/gitea/update-issue/update-issue.contract.json";
import addComment from "../nodes/v1/gitea/add-comment/add-comment";
import addCommentContract from "../nodes/v1/gitea/add-comment/add-comment.contract.json";
import createPullRequest from "../nodes/v1/gitea/create-pull-request/create-pull-request";
import createPullRequestContract from "../nodes/v1/gitea/create-pull-request/create-pull-request.contract.json";
import listPullRequests from "../nodes/v1/gitea/list-pull-requests/list-pull-requests";
import listPullRequestsContract from "../nodes/v1/gitea/list-pull-requests/list-pull-requests.contract.json";
import getFile from "../nodes/v1/gitea/get-file/get-file";
import getFileContract from "../nodes/v1/gitea/get-file/get-file.contract.json";
import commitFiles from "../nodes/v1/gitea/commit-files/commit-files";
import commitFilesContract from "../nodes/v1/gitea/commit-files/commit-files.contract.json";
import createRelease from "../nodes/v1/gitea/create-release/create-release";
import createReleaseContract from "../nodes/v1/gitea/create-release/create-release.contract.json";
import runWorkflow from "../nodes/v1/gitea/run-workflow/run-workflow";
import runWorkflowContract from "../nodes/v1/gitea/run-workflow/run-workflow.contract.json";
import verifyWebhook from "../nodes/v1/gitea/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/gitea/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-gitea-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { gitea: { ...conn, url: fake.url } },
  ...over,
});

describe("gitea/create-issue@1", () => {
  const input = { repo: "live/loja", title: "Bug", labels: [ "bug" ], dueDate: "2026-02-01" };

  test("POST /api/v1/repos/live/loja/issues: what it sends and what it answers", async () => {
    const out = await createIssue(input as any, ctx());
    expect(out).toEqual({ status: "created", number: 1, url: "https://git.example.com/live/loja/issues/1" } as any);
    fits(out, createIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/repos/live/loja/issues");
    expect(req.body).toEqual({ title: "Bug", labels: [ 5 ], due_date: "2026-02-01T00:00:00Z" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createIssue(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createIssueContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a label nobody made: invalid_input, no issue opened", async () => {
    fake.script({ path: "/api/v1/orgs/live/labels", body: [] });
    const e = await failure(createIssue({ ...input, labels: ["nope"] }, ctx()), createIssueContract, conn);
    expect([e.code, e.message]).toEqual(["invalid_input", "live/loja has no label nope"]);
    expect(fake.requests.some((r) => r.method === "POST")).toBe(false);
  });
});

describe("gitea/get-issue@1", () => {
  const input = { repo: "live/loja", number: 1 };

  test("GET /api/v1/repos/live/loja/issues/1: what it sends and what it answers", async () => {
    const out = await getIssue(input as any, ctx());
    expect(out).toEqual({ number: 1, title: "Bug", body: "x", state: "open", labels: [ "bug" ], assignees: [ "ana" ], author: "live", dueDate: null, url: "https://git.example.com/live/loja/issues/1", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" } as any);
    fits(out, getIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/repos/live/loja/issues/1");
  });
});

describe("gitea/list-issues@1", () => {
  const input = { repo: "live/loja", state: "all", labels: [ "bug", "pix" ], limit: 1 };

  test("GET /api/v1/repos/live/loja/issues: what it sends and what it answers", async () => {
    const out = await listIssues(input as any, ctx());
    expect(out).toEqual({ issues: [ { number: 1, title: "Bug", body: "x", state: "open", labels: [ "bug" ], assignees: [ "ana" ], author: "live", dueDate: null, url: "https://git.example.com/live/loja/issues/1", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" } ], total: 3 } as any);
    fits(out, listIssuesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/repos/live/loja/issues");
    expect(Object.fromEntries(req.query)).toEqual({ state: "all", labels: "bug,pix", limit: "1", type: "issues" });
  });
});

describe("gitea/update-issue@1", () => {
  const input = { repo: "live/loja", number: 1, state: "closed", labels: [ "bug" ] };

  test("PATCH /api/v1/repos/live/loja/issues/1: what it sends and what it answers", async () => {
    const out = await updateIssue(input as any, ctx());
    expect(out).toEqual({ number: 1, title: "Bug", body: "x", state: "open", labels: [ "bug" ], assignees: [ "ana" ], author: "live", dueDate: null, url: "https://git.example.com/live/loja/issues/1", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" } as any);
    fits(out, updateIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/api/v1/repos/live/loja/issues/1");
    expect(req.body).toEqual({ state: "closed" });
  });

  test("the labels go by id, all of them", async () => {
    await updateIssue({ ...input, labels: ["pix", "bug"] } as any, ctx());
    expect(fake.requests.find((r) => r.method === "PUT")!.body).toEqual({ labels: [6, 5] });
  });
});

describe("gitea/add-comment@1", () => {
  const input = { repo: "live/loja", number: 1, body: "Feito" };

  test("POST /api/v1/repos/live/loja/issues/1/comments: what it sends and what it answers", async () => {
    const out = await addComment(input as any, ctx());
    expect(out).toEqual({ status: "created", id: 9, url: "https://git.example.com/live/loja/issues/1#issuecomment-9" } as any);
    fits(out, addCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/repos/live/loja/issues/1/comments");
    expect(req.body).toEqual({ body: "Feito" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addComment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addCommentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("gitea/create-pull-request@1", () => {
  const input = { repo: "live/loja", title: "Pix", sourceBranch: "pix", targetBranch: "main" };

  test("POST /api/v1/repos/live/loja/pulls: what it sends and what it answers", async () => {
    const out = await createPullRequest(input as any, ctx());
    expect(out).toEqual({ number: 2, url: "https://git.example.com/live/loja/pulls/2" } as any);
    fits(out, createPullRequestContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/repos/live/loja/pulls");
    expect(req.body).toEqual({ title: "Pix", head: "pix", base: "main" });
  });
});

describe("gitea/list-pull-requests@1", () => {
  const input = { repo: "live/loja", state: "all" };

  test("GET /api/v1/repos/live/loja/pulls: what it sends and what it answers", async () => {
    const out = await listPullRequests(input as any, ctx());
    expect(out).toEqual({ pullRequests: [ { number: 2, title: "Pix", state: "open", draft: false, merged: false, sourceBranch: "pix", targetBranch: "main", author: "live", url: "https://git.example.com/live/loja/pulls/2", updatedAt: "2026-01-01T00:00:00Z" } ], total: 1 } as any);
    fits(out, listPullRequestsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/repos/live/loja/pulls");
    expect(Object.fromEntries(req.query)).toEqual({ state: "all" });
  });
});

describe("gitea/get-file@1", () => {
  const input = { repo: "live/loja", path: "docs/a b.md", ref: "main" };

  test("GET /api/v1/repos/live/loja/contents/docs/a%20b.md: what it sends and what it answers", async () => {
    const out = await getFile(input as any, ctx());
    expect(out).toEqual({ contentBase64: "T2zDoQ==", text: "Olá", size: 4, sha: "abc" } as any);
    fits(out, getFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/repos/live/loja/contents/docs/a%20b.md");
    expect(Object.fromEntries(req.query)).toEqual({ ref: "main" });
  });
});

describe("gitea/commit-files@1", () => {
  const input = { repo: "live/loja", message: "Docs", files: [ { path: "docs/a b.md", text: "Olá" } ], branch: "main" };

  test("POST /api/v1/repos/live/loja/contents: what it sends and what it answers", async () => {
    const out = await commitFiles(input as any, ctx());
    expect(out).toEqual({ status: "committed", commit: "c1", url: "https://git.example.com/live/loja/commit/c1" } as any);
    fits(out, commitFilesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/repos/live/loja/contents");
    expect(req.body).toEqual({ message: "Docs", branch: "main", files: [ { operation: "update", path: "docs/a b.md", sha: "abc", content: "T2zDoQ==" } ] });
  });

  test("a step that has started before sends nothing: maybe_committed", async () => {
    const out = await commitFiles(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_committed");
    fits(out, commitFilesContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a file that is new, one to delete", async () => {
    fake.script({ path: "/api/v1/repos/live/loja/contents/new.txt", status: 404, body: refusal(404, "not found") });
    await commitFiles({ ...input, files: [{ path: "new.txt", contentBase64: "b2k=" }] }, ctx());
    expect((fake.requests.at(-1)!.body as any).files).toEqual([{ operation: "create", path: "new.txt", content: "b2k=" }]);
    await commitFiles({ ...input, files: [{ path: "docs/a b.md", delete: true }] }, ctx());
    expect((fake.requests.at(-1)!.body as any).files).toEqual([{ operation: "delete", path: "docs/a b.md", sha: "abc" }]);
    expect((await failure(commitFiles({ ...input, files: [{ path: "a" }] }, ctx()), commitFilesContract, conn)).code).toBe("invalid_input");
  });
});

describe("gitea/create-release@1", () => {
  const input = { repo: "live/loja", tag: "v1" };

  test("POST /api/v1/repos/live/loja/releases: what it sends and what it answers", async () => {
    const out = await createRelease(input as any, ctx());
    expect(out).toEqual({ id: 4, url: "https://git.example.com/live/loja/releases/tag/v1" } as any);
    fits(out, createReleaseContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/repos/live/loja/releases");
    expect(req.body).toEqual({ tag_name: "v1", name: "v1" });
  });
});

describe("gitea/run-workflow@1", () => {
  const input = { repo: "live/loja", workflow: "deploy.yml", ref: "main", inputs: { env: "prod" } };

  test("POST /api/v1/repos/live/loja/actions/workflows/deploy.yml/dispatches: what it sends and what it answers", async () => {
    const out = await runWorkflow(input as any, ctx());
    expect(out).toEqual({ status: "started" } as any);
    fits(out, runWorkflowContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/repos/live/loja/actions/workflows/deploy.yml/dispatches");
    expect(req.body).toEqual({ ref: "main", inputs: { env: "prod" } });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await runWorkflow(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, runWorkflowContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("gitea/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { gitea: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"091b1c4aacf21eb0e26f162b8a80c08111fd9a0a20752cf19a104b56d43b2c93","event":"issues","body":"{\"action\":\"opened\",\"issue\":{\"number\":1,\"title\":\"Bug\"},\"repository\":{\"full_name\":\"live/loja\"},\"sender\":{\"login\":\"ana\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"event":"issues","action":"opened","repo":"live/loja","number":1,"sender":"ana","ref":null,"data":{"action":"opened","issue":{"number":1,"title":"Bug"},"repository":{"full_name":"live/loja"},"sender":{"login":"ana"}}} as any);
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
  [createIssue, { repo: "live/loja", title: "Bug", labels: [ "bug" ], dueDate: "2026-02-01" }, createIssueContract, "/api/v1/repos/live/loja/issues"],
  [getIssue, { repo: "live/loja", number: 1 }, getIssueContract, "/api/v1/repos/live/loja/issues/1"],
  [listIssues, { repo: "live/loja", state: "all", labels: [ "bug", "pix" ], limit: 1 }, listIssuesContract, "/api/v1/repos/live/loja/issues"],
  [updateIssue, { repo: "live/loja", number: 1, state: "closed", labels: [ "bug" ] }, updateIssueContract, "/api/v1/repos/live/loja/issues/1"],
  [addComment, { repo: "live/loja", number: 1, body: "Feito" }, addCommentContract, "/api/v1/repos/live/loja/issues/1/comments"],
  [createPullRequest, { repo: "live/loja", title: "Pix", sourceBranch: "pix", targetBranch: "main" }, createPullRequestContract, "/api/v1/repos/live/loja/pulls"],
  [listPullRequests, { repo: "live/loja", state: "all" }, listPullRequestsContract, "/api/v1/repos/live/loja/pulls"],
  [getFile, { repo: "live/loja", path: "docs/a b.md", ref: "main" }, getFileContract, "/api/v1/repos/live/loja/contents/docs/a%20b.md"],
  [commitFiles, { repo: "live/loja", message: "Docs", files: [ { path: "docs/a b.md", text: "Olá" } ], branch: "main" }, commitFilesContract, "/api/v1/repos/live/loja/contents"],
  [createRelease, { repo: "live/loja", tag: "v1" }, createReleaseContract, "/api/v1/repos/live/loja/releases"],
  [runWorkflow, { repo: "live/loja", workflow: "deploy.yml", ref: "main", inputs: { env: "prod" } }, runWorkflowContract, "/api/v1/repos/live/loja/actions/workflows/deploy.yml/dispatches"],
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
    const e: any = await run(input, ctx({ connections: { gitea: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
