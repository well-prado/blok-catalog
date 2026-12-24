// The gitlab nodes against the fake GitLab: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createIssue from "../nodes/v1/gitlab/create-issue/create-issue";
import createIssueContract from "../nodes/v1/gitlab/create-issue/create-issue.contract.json";
import addComment from "../nodes/v1/gitlab/add-comment/add-comment";
import addCommentContract from "../nodes/v1/gitlab/add-comment/add-comment.contract.json";
import runPipeline from "../nodes/v1/gitlab/run-pipeline/run-pipeline";
import runPipelineContract from "../nodes/v1/gitlab/run-pipeline/run-pipeline.contract.json";
import verifyWebhook from "../nodes/v1/gitlab/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/gitlab/verify-webhook/verify-webhook.contract.json";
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

describe("gitlab/create-issue@1", () => {
  const input = { project: "acme/app", title: "Broken login", labels: [ "bug", "auth" ] };

  test("POST /api/v4/projects/acme%2Fapp/issues: what it sends and what it answers", async () => {
    const out = await createIssue(input as any, ctx());
    expect(out).toEqual({ status: "created", iid: 14, url: "https://gitlab.com/acme/app/-/issues/14" } as any);
    fits(out, createIssueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v4/projects/acme%2Fapp/issues");
    expect(req.body).toEqual({ title: "Broken login", labels: "bug,auth" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createIssue(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createIssueContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("gitlab/add-comment@1", () => {
  const input = { project: "42", iid: 14, body: "Fixed" };

  test("POST /api/v4/projects/42/issues/14/notes: what it sends and what it answers", async () => {
    const out = await addComment(input as any, ctx());
    expect(out).toEqual({ status: "created", id: 302 } as any);
    fits(out, addCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v4/projects/42/issues/14/notes");
    expect(req.body).toEqual({ body: "Fixed" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addComment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addCommentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("gitlab/run-pipeline@1", () => {
  const input = { project: "42", ref: "main", variables: { DEPLOY: true } };

  test("POST /api/v4/projects/42/pipeline: what it sends and what it answers", async () => {
    const out = await runPipeline(input as any, ctx());
    expect(out).toEqual({ status: "created", id: 61, url: "https://gitlab.com/acme/app/-/pipelines/61" } as any);
    fits(out, runPipelineContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v4/projects/42/pipeline");
    expect(req.body).toEqual({ ref: "main", variables: [ { key: "DEPLOY", value: "true" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await runPipeline(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, runPipelineContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("gitlab/verify-webhook@1", () => {
  test("a connection without webhookSecret is a configuration error, never a pass", async () => {
    const e: any = await verifyWebhook({ token: "", body: "{}" }, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createIssue, { project: "acme/app", title: "Broken login", labels: [ "bug", "auth" ] }, createIssueContract, "/api/v4/projects/acme%2Fapp/issues"],
  [addComment, { project: "42", iid: 14, body: "Fixed" }, addCommentContract, "/api/v4/projects/42/issues/14/notes"],
  [runPipeline, { project: "42", ref: "main", variables: { DEPLOY: true } }, runPipelineContract, "/api/v4/projects/42/pipeline"],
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
