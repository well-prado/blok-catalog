// The failures every github API node shares, against the fake: wrong token, rate limits, 5xx, a dropped connection,
// nothing listening.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, OWNER, REPO, startFakeGitHub } from "../fake/server";
import commentContract from "../nodes/v1/github/add-comment/add-comment.contract.json";
import comment from "../nodes/v1/github/add-comment/add-comment";
import issueContract from "../nodes/v1/github/create-issue/create-issue.contract.json";
import issue from "../nodes/v1/github/create-issue/create-issue";
import dispatchContract from "../nodes/v1/github/dispatch-workflow/dispatch-workflow.contract.json";
import dispatch from "../nodes/v1/github/dispatch-workflow/dispatch-workflow";
import { failure } from "./contract";

const fake = startFakeGitHub();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ github: { token: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (connections: unknown = conn()) => ({ stepKey: "run_1:s", attempt: 1, stepStarts: 1, connections });
const at = { owner: OWNER, repo: REPO };
const nodes = [
  { name: "create-issue", contract: issueContract, path: "/repos/*/*/issues", run: (c: any) => issue({ ...at, title: "x" }, c) },
  { name: "add-comment", contract: commentContract, path: "/repos/*/*/issues/*/comments", run: (c: any) => comment({ ...at, number: 1, body: "x" }, c) },
  {
    name: "dispatch-workflow",
    contract: dispatchContract,
    path: "/repos/*/*/actions/workflows/*/dispatches",
    run: (c: any) => dispatch({ ...at, workflow: "deploy.yml", ref: "main" }, c),
  },
];

for (const n of nodes)
  describe(n.name, () => {
    test("a wrong token: github_unauthorized, and the message does not carry it", async () => {
      const e = await failure(n.run(ctx(conn({ token: "wrong-github-token" }))), n.contract, FAKE_TOKEN);
      expect(e).toMatchObject({ code: "github_unauthorized", message: "Bad credentials" });
      expect(e.message).not.toContain("wrong-github-token");
    });

    test("a secondary rate limit (403 + retry-after): github_rate_limited", async () => {
      fake.limit({ "retry-after": "7" });
      const e = await failure(n.run(ctx()), n.contract, FAKE_TOKEN);
      expect(e.code).toBe("github_rate_limited");
      expect(e.message).toContain("retry after 7 s");
    });

    test("a primary rate limit (403 + x-ratelimit-remaining: 0): github_rate_limited until the reset", async () => {
      fake.limit({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 60) });
      const e = await failure(n.run(ctx()), n.contract, FAKE_TOKEN);
      expect(e.code).toBe("github_rate_limited");
      expect(e.message).toMatch(/retry after (59|60) s/);
    });

    test("a 429: github_rate_limited", async () => {
      fake.script({ path: n.path, status: 429, body: { message: "API rate limit exceeded" } });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("github_rate_limited");
    });

    test("a 403 that is not a rate limit: github_refused", async () => {
      fake.script({ path: n.path, status: 403, body: { message: "Resource not accessible by personal access token" } });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("github_refused");
    });

    test("a 5xx: github_unreachable", async () => {
      fake.script({ path: n.path, status: 502 });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("github_unreachable");
    });

    test("a dropped connection: github_unreachable", async () => {
      fake.script({ path: n.path, drop: true });
      expect((await failure(n.run(ctx()), n.contract, FAKE_TOKEN)).code).toBe("github_unreachable");
    });

    test("nothing listening: github_unreachable", async () => {
      expect((await failure(n.run(ctx(conn({ apiBase: "http://127.0.0.1:1" }))), n.contract, FAKE_TOKEN)).code).toBe("github_unreachable");
    });

    test("no token in the connection: a configuration error, nothing sent", async () => {
      const e: any = await n.run(ctx({ github: { apiBase: fake.url } })).catch((e: unknown) => e);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBeUndefined();
      expect(fake.requests).toHaveLength(0);
    });
  });
