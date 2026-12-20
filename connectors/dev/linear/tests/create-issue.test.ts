// linear/create-issue@1 against the fake Linear GraphQL API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, FAKE_OAUTH, TEAM, startFakeLinear } from "../fake/server";
import contract from "../nodes/v1/linear/create-issue/create-issue.contract.json";
import execute from "../nodes/v1/linear/create-issue/create-issue";
import { failure, fits } from "./contract";

const fake = startFakeLinear();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ linear: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:issue", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const issue = { teamId: TEAM, title: "Checkout fails on Safari" };
const fails = (p: Promise<unknown>) => failure(p, contract, FAKE_KEY, FAKE_OAUTH);
const gql = (message: string, code: string, type: string) => ({ errors: [{ message, extensions: { type, code, userPresentableMessage: message } }] });

test("creates the issue once with the issueCreate mutation and the personal key as is", async () => {
  const out = await execute({ ...issue, description: "**Steps**: pay", priority: 2, labelIds: ["l1"], dueDate: "2027-01-10" }, ctx());
  expect(out).toEqual({ status: "created", id: "a1b2c3d4-0000-4000-8000-000000000123", identifier: "ENG-123", url: "https://linear.app/acme/issue/eng-123" });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: "/graphql" });
  expect(r.headers.get("authorization")).toBe(FAKE_KEY);
  expect(r.body.query).toContain("issueCreate(input: $input)");
  expect(r.body.variables).toEqual({ input: { teamId: TEAM, title: issue.title, description: "**Steps**: pay", priority: 2, labelIds: ["l1"], dueDate: "2027-01-10" } });
});

test("an OAuth token goes as Bearer", async () => {
  await execute(issue, ctx({ connections: { linear: { accessToken: FAKE_OAUTH, apiBase: fake.url } } }));
  expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${FAKE_OAUTH}`);
});

test("a step that started before creates nothing and answers maybe_created", async () => {
  const out = await execute(issue, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_created" });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it creates", async () => {
  expect(await execute(issue, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "created" });
});

test("no key: a configuration error, nothing sent", async () => {
  const e: any = await execute(issue, ctx({ connections: { linear: { apiBase: fake.url } } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors (GraphQL errors arrive in the body, with 200 or 400)", () => {
  test("an empty title: invalid_input before any call", async () => {
    expect((await fails(execute({ ...issue, title: "" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("INPUT_ERROR: invalid_input in Linear's words", async () => {
    fake.script({ path: "/graphql", status: 200, body: gql("Argument Validation Error: priority", "INPUT_ERROR", "invalid input") });
    expect(await fails(execute(issue, ctx()))).toMatchObject({ code: "invalid_input", message: "Argument Validation Error: priority" });
  });

  test("an unknown team: not_found", async () => {
    expect((await fails(execute({ ...issue, teamId: "nope" }, ctx()))).code).toBe("not_found");
  });

  test("a wrong key: unauthorized, and the message carries no key", async () => {
    const e = await fails(execute(issue, ctx({ connections: conn({ apiKey: "lin_api_wrong" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("lin_api_wrong");
  });

  test("FORBIDDEN: forbidden", async () => {
    fake.script({ path: "/graphql", status: 200, body: gql("You don't have access to this team", "FORBIDDEN", "forbidden") });
    expect((await fails(execute(issue, ctx()))).code).toBe("forbidden");
  });

  test("RATELIMITED (HTTP 400): rate_limited", async () => {
    fake.script({ path: "/graphql", status: 400, body: gql("Rate limit exceeded", "RATELIMITED", "ratelimited") });
    const e = await fails(execute(issue, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("a plan's issue limit: quota_exceeded", async () => {
    fake.script({ path: "/graphql", status: 400, body: gql("Usage limit exceeded", "USAGE_LIMIT_EXCEEDED", "usage limit exceeded") });
    expect((await fails(execute(issue, ctx()))).code).toBe("quota_exceeded");
  });

  test("success: false: provider_rejected", async () => {
    fake.script({ path: "/graphql", status: 200, body: { data: { issueCreate: { success: false, issue: null } } } });
    expect((await fails(execute(issue, ctx()))).code).toBe("provider_rejected");
  });

  test("an unknown GraphQL error code: provider_rejected", async () => {
    fake.script({ path: "/graphql", status: 200, body: gql("Team is archived", "OTHER", "other") });
    expect((await fails(execute(issue, ctx()))).code).toBe("provider_rejected");
  });

  test("HTTP 429 without a body: rate_limited", async () => {
    fake.script({ path: "/graphql", status: 429 });
    expect((await fails(execute(issue, ctx()))).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable, the issue may have been created", async () => {
    fake.script({ path: "/graphql", status: 502 });
    const e = await fails(execute(issue, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been created");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/graphql", drop: true });
    expect((await fails(execute(issue, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable, nothing was sent", async () => {
    const e = await fails(execute(issue, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("nothing was sent");
  });
});
