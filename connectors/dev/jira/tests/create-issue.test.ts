// jira/create-issue@1 against the fake Jira: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_EMAIL, FAKE_TOKEN, PROJECT, startFakeJira } from "../fake/server";
import contract from "../nodes/v1/jira/create-issue/create-issue.contract.json";
import execute, { toAdf } from "../nodes/v1/jira/create-issue/create-issue";
import { failure, fits } from "./contract";

const fake = startFakeJira();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ jira: { site: "acme", email: FAKE_EMAIL, apiToken: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:issue", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const issue = { projectKey: PROJECT, summary: "Checkout fails on Safari" };
const BASIC = btoa(`${FAKE_EMAIL}:${FAKE_TOKEN}`);
const fails = (p: Promise<unknown>) => failure(p, contract, FAKE_TOKEN, BASIC);

test("creates the issue once, Basic email:apiToken, the description as ADF", async () => {
  const out = await execute(
    { ...issue, issueType: "Bug", description: "Steps:\n1. pay\n\nExpected: it works", labels: ["web"], priority: "High", assigneeAccountId: "5b10a2844c20165700ede21g", parentKey: "ENG-1" },
    ctx(),
  );
  expect(out).toEqual({ status: "created", id: "10042", key: "ENG-42", url: `${fake.url}/browse/ENG-42` });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: "/rest/api/3/issue" });
  expect(r.headers.get("authorization")).toBe(`Basic ${BASIC}`);
  expect(r.body).toEqual({
    fields: {
      project: { key: "ENG" },
      issuetype: { name: "Bug" },
      summary: issue.summary,
      description: {
        type: "doc",
        version: 1,
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Steps:" }, { type: "hardBreak" }, { type: "text", text: "1. pay" }] },
          { type: "paragraph", content: [{ type: "text", text: "Expected: it works" }] },
        ],
      },
      labels: ["web"],
      priority: { name: "High" },
      assignee: { accountId: "5b10a2844c20165700ede21g" },
      parent: { key: "ENG-1" },
    },
  });
});

test("the issue type defaults to Task, and no description sends none", async () => {
  await execute(issue, ctx());
  expect(fake.requests[0]!.body).toEqual({ fields: { project: { key: "ENG" }, issuetype: { name: "Task" }, summary: issue.summary } });
});

test("ADF: CRLF and runs of blank lines", () => {
  expect(toAdf("a\r\n\r\n\r\nb")).toEqual({
    type: "doc",
    version: 1,
    content: [
      { type: "paragraph", content: [{ type: "text", text: "a" }] },
      { type: "paragraph", content: [{ type: "text", text: "b" }] },
    ],
  });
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

describe("configuration errors: no code, nothing sent", () => {
  for (const [what, jira] of [
    ["no apiToken", { site: "acme", email: FAKE_EMAIL }],
    ["no site nor apiBase", { email: FAKE_EMAIL, apiToken: FAKE_TOKEN }],
  ] as const)
    test(what, async () => {
      const e: any = await execute(issue, ctx({ connections: { jira } })).catch((e) => e);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBeUndefined();
      expect(String(e.message)).not.toContain(FAKE_TOKEN);
      expect(fake.requests).toHaveLength(0);
    });
});

describe("errors", () => {
  test("a bad project key: invalid_input before any call", async () => {
    expect((await fails(execute({ ...issue, projectKey: "eng" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a 400 from Jira: invalid_input with the field's message", async () => {
    const e = await fails(execute({ ...issue, projectKey: "OPS" }, ctx()));
    expect(e).toMatchObject({ code: "invalid_input", message: "project: valid project is required" });
  });

  test("a wrong token: unauthorized, and the message carries no token", async () => {
    const e = await fails(execute(issue, ctx({ connections: conn({ apiToken: "wrong-jira-token" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-jira-token");
  });

  test("403: forbidden", async () => {
    fake.script({ path: "/rest/api/3/issue", status: 403, body: { errorMessages: ["You do not have permission to create issues in this project."], errors: {} } });
    expect((await fails(execute(issue, ctx()))).code).toBe("forbidden");
  });

  test("404: not_found", async () => {
    fake.script({ path: "/rest/api/3/issue", status: 404, body: { errorMessages: ["Issue does not exist or you do not have permission to see it."], errors: {} } });
    expect((await fails(execute(issue, ctx()))).code).toBe("not_found");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/rest/api/3/issue", status: 429, body: { errorMessages: ["Rate limit exceeded."], errors: {} } });
    const e = await fails(execute(issue, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("a 5xx: upstream_unavailable, the issue may have been created", async () => {
    fake.script({ path: "/rest/api/3/issue", status: 500 });
    const e = await fails(execute(issue, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been created");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/rest/api/3/issue", drop: true });
    expect((await fails(execute(issue, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable, nothing was sent", async () => {
    const e = await fails(execute(issue, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("nothing was sent");
  });
});
