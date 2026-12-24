// The linear nodes against the fake Linear: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/issues";
import getIssue from "../nodes/v1/linear/get-issue/get-issue";
import getIssueContract from "../nodes/v1/linear/get-issue/get-issue.contract.json";
import listIssues from "../nodes/v1/linear/list-issues/list-issues";
import listIssuesContract from "../nodes/v1/linear/list-issues/list-issues.contract.json";
import updateIssue from "../nodes/v1/linear/update-issue/update-issue";
import updateIssueContract from "../nodes/v1/linear/update-issue/update-issue.contract.json";
import addComment from "../nodes/v1/linear/add-comment/add-comment";
import addCommentContract from "../nodes/v1/linear/add-comment/add-comment.contract.json";
import listTeams from "../nodes/v1/linear/list-teams/list-teams";
import listTeamsContract from "../nodes/v1/linear/list-teams/list-teams.contract.json";
import verifyWebhook from "../nodes/v1/linear/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/linear/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./failures";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-linear-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { linear: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("linear/get-issue@1", () => {
  const input = { issueId: "ENG-12" };

  test("POST /graphql: what it sends and what it answers", async () => {
    const out = await getIssue(input as any, ctx());
    expect(out).toEqual({ id: "u1", identifier: "ENG-12", title: "Fix it", description: "", url: "https://linear.app/x/ENG-12", state: "Todo", stateType: "unstarted", priority: 2, assignee: "Ada", team: "ENG", project: null, labels: [ "bug" ], dueDate: null, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z" } as any);
    fits(out, getIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/graphql");
  });

  test("not there, as GraphQL says it: not_found", async () => {
    fake.script({ path: "/graphql", status: 200, body: { errors: [{ message: "Entity not found: Issue", extensions: { code: "INPUT_ERROR", userPresentableMessage: "Could not find referenced Issue." } }] } });
    expect((await failure(getIssue(input, ctx()), getIssueContract, conn)).code).toBe("not_found");
  });

  test("the hour's requests are over: rate_limited, with the wait", async () => {
    const reset = String(Date.now() + 60_000);
    fake.script({ path: "/graphql", status: 400, headers: { "x-ratelimit-requests-reset": reset }, body: { errors: [{ message: "Rate limit exceeded", extensions: { code: "RATELIMITED" } }] } });
    const e: any = await failure(getIssue(input, ctx()), getIssueContract, conn);
    expect(e.code).toBe("rate_limited");
    expect(e.retryAfterMs).toBeGreaterThan(50_000);
  });
});

describe("linear/list-issues@1", () => {
  const input = { team: "ENG", stateTypes: [ "started" ] };

  test("POST /graphql: what it sends and what it answers", async () => {
    const out = await listIssues(input as any, ctx());
    expect(out).toEqual({ issues: [ { id: "u1", identifier: "ENG-12", title: "Fix it", description: "", url: "https://linear.app/x/ENG-12", state: "Todo", stateType: "unstarted", priority: 2, assignee: "Ada", team: "ENG", project: null, labels: [ "bug" ], dueDate: null, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z" } ], cursor: "e1" } as any);
    fits(out, listIssuesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/graphql");
  });

  test("the filter it sends", async () => {
    await listIssues(input as any, ctx());
    expect(fake.requests[0]!.body.variables).toEqual({ filter: { team: { key: { eq: "ENG" } }, state: { type: { in: ["started"] } } }, first: 50 });
  });
});

describe("linear/update-issue@1", () => {
  const input = { issueId: "ENG-12", stateId: "s1" };

  test("POST /graphql: what it sends and what it answers", async () => {
    const out = await updateIssue(input as any, ctx());
    expect(out).toEqual({ id: "u1", identifier: "ENG-12", title: "Fix it", description: "", url: "https://linear.app/x/ENG-12", state: "Todo", stateType: "unstarted", priority: 2, assignee: "Ada", team: "ENG", project: null, labels: [ "bug" ], dueDate: null, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z" } as any);
    fits(out, updateIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/graphql");
  });

  test("only what changes", async () => {
    await updateIssue(input, ctx());
    expect(fake.requests[0]!.body.variables).toEqual({ id: "ENG-12", input: { stateId: "s1" } });
  });
});

describe("linear/add-comment@1", () => {
  const input = { issueId: "ENG-12", body: "Done" };

  test("POST /graphql: what it sends and what it answers", async () => {
    const out = await addComment(input as any, ctx());
    expect(out).toEqual({ status: "created", commentId: "c1", url: "https://linear.app/c1" } as any);
    fits(out, addCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/graphql");
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addComment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addCommentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("linear/list-teams@1", () => {
  const input = {};

  test("POST /graphql: what it sends and what it answers", async () => {
    const out = await listTeams(input as any, ctx());
    expect(out).toEqual({ teams: [ { id: "t1", key: "ENG", name: "Engineering", states: [ { id: "s1", name: "Todo", type: "unstarted" } ] } ] } as any);
    fits(out, listTeamsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/graphql");
  });
});

describe("linear/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { linear: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"e340b15fd6789b952ff8ad3d50e03a987d546280b0f6afd5165b18e044c2b420","body":"{\"action\":\"create\",\"type\":\"Issue\",\"data\":{\"id\":\"u1\"},\"webhookTimestamp\":1770000000000}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"Issue","action":"create","event":{"action":"create","type":"Issue","data":{"id":"u1"},"webhookTimestamp":1770000000000}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
    expect(await code({}, hookCtx({ now: 1770000605000 }))).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getIssue, { issueId: "ENG-12" }, getIssueContract, "/graphql"],
  [listIssues, { team: "ENG", stateTypes: [ "started" ] }, listIssuesContract, "/graphql"],
  [updateIssue, { issueId: "ENG-12", stateId: "s1" }, updateIssueContract, "/graphql"],
  [addComment, { issueId: "ENG-12", body: "Done" }, addCommentContract, "/graphql"],
  [listTeams, {}, listTeamsContract, "/graphql"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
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
    const e: any = await run(input, ctx({ connections: { linear: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
