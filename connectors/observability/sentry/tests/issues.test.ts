// The sentry nodes against the fake Sentry: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/issues";
import listIssues from "../nodes/v1/sentry/list-issues/list-issues";
import listIssuesContract from "../nodes/v1/sentry/list-issues/list-issues.contract.json";
import getIssue from "../nodes/v1/sentry/get-issue/get-issue";
import getIssueContract from "../nodes/v1/sentry/get-issue/get-issue.contract.json";
import updateIssue from "../nodes/v1/sentry/update-issue/update-issue";
import updateIssueContract from "../nodes/v1/sentry/update-issue/update-issue.contract.json";
import verifyWebhook from "../nodes/v1/sentry/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/sentry/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { authToken: "fake-sentry-authtoken", organization: "fake-sentry-organization" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { sentry: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("sentry/list-issues@1", () => {
  const input = {};

  test("GET /api/0/organizations/fake-sentry-organization/issues/: what it sends and what it answers", async () => {
    const out = await listIssues(input as any, ctx());
    expect(out).toEqual({ issues: [ { id: "9", shortId: "WEB-1", title: "TypeError", culprit: "app.js", level: "error", issueStatus: "unresolved", events: 12, users: 3, firstSeen: "2026-12-01T00:00:00Z", lastSeen: "2026-12-02T00:00:00Z", project: "web", url: "https://acme.sentry.io/issues/9/" } ], cursor: "0:25:0" } as any);
    fits(out, listIssuesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/0/organizations/fake-sentry-organization/issues/");
    expect(Object.fromEntries(req.query)).toEqual({ query: "is:unresolved", statsPeriod: "14d", sort: "date", limit: "25" });
  });
});

describe("sentry/get-issue@1", () => {
  const input = { issueId: "9" };

  test("GET /api/0/organizations/fake-sentry-organization/issues/9/events/latest/: what it sends and what it answers", async () => {
    const out = await getIssue(input as any, ctx());
    expect(out).toEqual({ id: "9", shortId: "WEB-1", title: "TypeError", culprit: "app.js", level: "error", issueStatus: "unresolved", events: 12, users: 3, firstSeen: "2026-12-01T00:00:00Z", lastSeen: "2026-12-02T00:00:00Z", project: "web", url: "https://acme.sentry.io/issues/9/", latest: { eventId: "e1", at: "2026-12-02T00:00:00Z", message: "TypeError: x is null", stack: [ "b.js:2 run", "a.js:1 main" ], tags: { browser: "Chrome" } } } as any);
    fits(out, getIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/0/organizations/fake-sentry-organization/issues/9/events/latest/");
  });
});

describe("sentry/update-issue@1", () => {
  const input = { issueId: "9", status: "resolved" };

  test("PUT /api/0/organizations/fake-sentry-organization/issues/9/: what it sends and what it answers", async () => {
    const out = await updateIssue(input as any, ctx());
    expect(out).toEqual({ issueStatus: "resolved" } as any);
    fits(out, updateIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/0/organizations/fake-sentry-organization/issues/9/");
    expect(req.body).toEqual({ status: "resolved" });
  });
});

describe("sentry/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { sentry: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"83646e147b0464b349ebace510b0fb20b2479808f673cbe539c814efb6b250a6","resource":"issue","body":"{\"action\":\"created\",\"data\":{\"issue\":{\"id\":\"9\",\"title\":\"TypeError\"}},\"actor\":{\"type\":\"application\",\"id\":\"sentry\",\"name\":\"Sentry\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"resource":"issue","action":"created","data":{"issue":{"id":"9","title":"TypeError"}}} as any);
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
  [listIssues, {}, listIssuesContract, "/api/0/organizations/fake-sentry-organization/issues/"],
  [getIssue, { issueId: "9" }, getIssueContract, "/api/0/organizations/fake-sentry-organization/issues/9/"],
  [updateIssue, { issueId: "9", status: "resolved" }, updateIssueContract, "/api/0/organizations/fake-sentry-organization/issues/9/"],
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
    const e: any = await run(input, ctx({ connections: { sentry: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
