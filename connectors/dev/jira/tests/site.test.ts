// The jira nodes against the fake Jira: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/site";
import searchIssues from "../nodes/v1/jira/search-issues/search-issues";
import searchIssuesContract from "../nodes/v1/jira/search-issues/search-issues.contract.json";
import getIssue from "../nodes/v1/jira/get-issue/get-issue";
import getIssueContract from "../nodes/v1/jira/get-issue/get-issue.contract.json";
import updateIssue from "../nodes/v1/jira/update-issue/update-issue";
import updateIssueContract from "../nodes/v1/jira/update-issue/update-issue.contract.json";
import transitionIssue from "../nodes/v1/jira/transition-issue/transition-issue";
import transitionIssueContract from "../nodes/v1/jira/transition-issue/transition-issue.contract.json";
import addComment from "../nodes/v1/jira/add-comment/add-comment";
import addCommentContract from "../nodes/v1/jira/add-comment/add-comment.contract.json";
import addAttachment from "../nodes/v1/jira/add-attachment/add-attachment";
import addAttachmentContract from "../nodes/v1/jira/add-attachment/add-attachment.contract.json";
import findUsers from "../nodes/v1/jira/find-users/find-users";
import findUsersContract from "../nodes/v1/jira/find-users/find-users.contract.json";
import verifyWebhook from "../nodes/v1/jira/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/jira/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./failures";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { site: "acme", email: "ada@example.com", apiToken: "fake-jira-apitoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { jira: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("jira/search-issues@1", () => {
  const input = { jql: "project = ENG", limit: 10 };

  test("POST /rest/api/3/search/jql: what it sends and what it answers", async () => {
    const out = await searchIssues(input as any, ctx());
    expect(out).toEqual({ issues: [ { id: "1", key: "ENG-7", summary: "It breaks", description: "Steps\nTwo", status: "Doing", statusCategory: "In Progress", type: "Bug", priority: "High", assignee: { accountId: "a1", name: "Ada" }, reporter: null, labels: [ "p1" ], createdAt: "2026-12-01", updatedAt: "2026-12-02", dueDate: null, fields: { summary: "It breaks", description: { type: "doc", version: 1, content: [ { type: "paragraph", content: [ { type: "text", text: "Steps" }, { type: "hardBreak" }, { type: "text", text: "Two" } ] } ] }, status: { name: "Doing", statusCategory: { name: "In Progress" } }, issuetype: { name: "Bug" }, priority: { name: "High" }, assignee: { accountId: "a1", displayName: "Ada" }, reporter: null, labels: [ "p1" ], created: "2026-12-01", updated: "2026-12-02", duedate: null } } ], nextPageToken: "t2" } as any);
    fits(out, searchIssuesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/rest/api/3/search/jql");
    expect(req.body).toEqual({ jql: "project = ENG", fields: [ "summary", "description", "status", "issuetype", "priority", "assignee", "reporter", "labels", "created", "updated", "duedate" ], maxResults: 10 });
  });
});

describe("jira/get-issue@1", () => {
  const input = { issueKey: "ENG-7" };

  test("GET /rest/api/3/issue/ENG-7: what it sends and what it answers", async () => {
    const out = await getIssue(input as any, ctx());
    expect(out).toEqual({ issue: { id: "1", key: "ENG-7", summary: "It breaks", description: "Steps\nTwo", status: "Doing", statusCategory: "In Progress", type: "Bug", priority: "High", assignee: { accountId: "a1", name: "Ada" }, reporter: null, labels: [ "p1" ], createdAt: "2026-12-01", updatedAt: "2026-12-02", dueDate: null, fields: { summary: "It breaks", description: { type: "doc", version: 1, content: [ { type: "paragraph", content: [ { type: "text", text: "Steps" }, { type: "hardBreak" }, { type: "text", text: "Two" } ] } ] }, status: { name: "Doing", statusCategory: { name: "In Progress" } }, issuetype: { name: "Bug" }, priority: { name: "High" }, assignee: { accountId: "a1", displayName: "Ada" }, reporter: null, labels: [ "p1" ], created: "2026-12-01", updated: "2026-12-02", duedate: null } } } as any);
    fits(out, getIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/rest/api/3/issue/ENG-7");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "summary,description,status,issuetype,priority,assignee,reporter,labels,created,updated,duedate" });
  });
});

describe("jira/update-issue@1", () => {
  const input = { issueKey: "ENG-7", summary: "New", assigneeAccountId: null, fields: { customfield_1: 3 } };

  test("PUT /rest/api/3/issue/ENG-7: what it sends and what it answers", async () => {
    const out = await updateIssue(input as any, ctx());
    expect(out).toEqual({ updated: true } as any);
    fits(out, updateIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/rest/api/3/issue/ENG-7");
    expect(req.body).toEqual({ fields: { summary: "New", assignee: null, customfield_1: 3 } });
  });
});

describe("jira/transition-issue@1", () => {
  const input = { issueKey: "ENG-7", to: "done" };

  test("POST /rest/api/3/issue/ENG-7/transitions: what it sends and what it answers", async () => {
    const out = await transitionIssue(input as any, ctx());
    expect(out).toEqual({ moved: true, status: "Done" } as any);
    fits(out, transitionIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/rest/api/3/issue/ENG-7/transitions");
    expect(req.body).toEqual({ transition: { id: "31" } });
  });

  test("already there: nothing moves; no way there: conflict, with where it can go", async () => {
    expect(await transitionIssue({ issueKey: "ENG-7", to: "Doing" }, ctx())).toEqual({ moved: false, status: "Doing" });
    const e = await failure(transitionIssue({ issueKey: "ENG-7", to: "Shipped" }, ctx()), transitionIssueContract, conn);
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("Doing, Done");
  });
});

describe("jira/add-comment@1", () => {
  const input = { issueKey: "ENG-7", body: "Fixed\n\nThanks" };

  test("POST /rest/api/3/issue/ENG-7/comment: what it sends and what it answers", async () => {
    const out = await addComment(input as any, ctx());
    expect(out).toEqual({ status: "created", commentId: "50" } as any);
    fits(out, addCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/rest/api/3/issue/ENG-7/comment");
    expect(req.body).toEqual({ body: { type: "doc", version: 1, content: [ { type: "paragraph", content: [ { type: "text", text: "Fixed" } ] }, { type: "paragraph", content: [ { type: "text", text: "Thanks" } ] } ] } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addComment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addCommentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("jira/add-attachment@1", () => {
  const input = { issueKey: "ENG-7", filename: "a.txt", contentBase64: "aGk=" };

  test("POST /rest/api/3/issue/ENG-7/attachments: what it sends and what it answers", async () => {
    const out = await addAttachment(input as any, ctx());
    expect(out).toEqual({ status: "created", attachmentId: "70" } as any);
    fits(out, addAttachmentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/rest/api/3/issue/ENG-7/attachments");
    expect(req.headers.get("x-atlassian-token")).toBe("no-check");
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addAttachment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addAttachmentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("jira/find-users@1", () => {
  const input = { query: "ada" };

  test("GET /rest/api/3/user/search: what it sends and what it answers", async () => {
    const out = await findUsers(input as any, ctx());
    expect(out).toEqual({ users: [ { accountId: "a1", name: "Ada", email: null, active: true } ] } as any);
    fits(out, findUsersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/rest/api/3/user/search");
    expect(Object.fromEntries(req.query)).toEqual({ query: "ada" });
  });
});

describe("jira/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { jira: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"sha256=6cd1beef290a40fa70e1c5d9a99569f36eb3fa6f2def27e65d0674cd46a1f208","body":"{\"webhookEvent\":\"jira:issue_created\",\"timestamp\":1770000000000,\"issue\":{\"key\":\"ENG-7\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"jira:issue_created","issueKey":"ENG-7","event":{"webhookEvent":"jira:issue_created","timestamp":1770000000000,"issue":{"key":"ENG-7"}}} as any);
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
  [searchIssues, { jql: "project = ENG", limit: 10 }, searchIssuesContract, "/rest/api/3/search/jql"],
  [getIssue, { issueKey: "ENG-7" }, getIssueContract, "/rest/api/3/issue/ENG-7"],
  [updateIssue, { issueKey: "ENG-7", summary: "New", assigneeAccountId: null, fields: { customfield_1: 3 } }, updateIssueContract, "/rest/api/3/issue/ENG-7"],
  [transitionIssue, { issueKey: "ENG-7", to: "done" }, transitionIssueContract, "/rest/api/3/issue/ENG-7/transitions"],
  [addComment, { issueKey: "ENG-7", body: "Fixed\n\nThanks" }, addCommentContract, "/rest/api/3/issue/ENG-7/comment"],
  [addAttachment, { issueKey: "ENG-7", filename: "a.txt", contentBase64: "aGk=" }, addAttachmentContract, "/rest/api/3/issue/ENG-7/attachments"],
  [findUsers, { query: "ada" }, findUsersContract, "/rest/api/3/user/search"],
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
    const e: any = await run(input, ctx({ connections: { jira: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
