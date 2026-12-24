// The netlify nodes against the fake Netlify: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import startBuild from "../nodes/v1/netlify/start-build/start-build";
import startBuildContract from "../nodes/v1/netlify/start-build/start-build.contract.json";
import listDeploys from "../nodes/v1/netlify/list-deploys/list-deploys";
import listDeploysContract from "../nodes/v1/netlify/list-deploys/list-deploys.contract.json";
import restoreDeploy from "../nodes/v1/netlify/restore-deploy/restore-deploy";
import restoreDeployContract from "../nodes/v1/netlify/restore-deploy/restore-deploy.contract.json";
import listSubmissions from "../nodes/v1/netlify/list-submissions/list-submissions";
import listSubmissionsContract from "../nodes/v1/netlify/list-submissions/list-submissions.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-netlify-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { netlify: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("netlify/start-build@1", () => {
  const input = { siteId: "s1", clearCache: true };

  test("POST /sites/s1/builds: what it sends and what it answers", async () => {
    const out = await startBuild(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "b1", deployId: "d1" } as any);
    fits(out, startBuildContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/sites/s1/builds");
    expect(Object.fromEntries(req.query)).toEqual({ clear_cache: "true" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await startBuild(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, startBuildContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("netlify/list-deploys@1", () => {
  const input = { siteId: "s1", production: true };

  test("GET /sites/s1/deploys: what it sends and what it answers", async () => {
    const out = await listDeploys(input as any, ctx());
    expect(out).toEqual({ deploys: [ { id: "d1", state: "ready", context: "production", branch: "main", commit: "abc", url: "https://d1--site.netlify.app", error: null, createdAt: "2026-01-01T00:00:00Z" } ] } as any);
    fits(out, listDeploysContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/sites/s1/deploys");
    expect(Object.fromEntries(req.query)).toEqual({ production: "true", per_page: "20" });
  });
});

describe("netlify/restore-deploy@1", () => {
  const input = { siteId: "s1", deployId: "d1" };

  test("POST /sites/s1/deploys/d1/restore: what it sends and what it answers", async () => {
    const out = await restoreDeploy(input as any, ctx());
    expect(out).toEqual({ deploy: { id: "d1", state: "ready", context: "production", branch: "main", commit: "abc", url: "https://d1--site.netlify.app", error: null, createdAt: "2026-01-01T00:00:00Z" } } as any);
    fits(out, restoreDeployContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/sites/s1/deploys/d1/restore");
  });
});

describe("netlify/list-submissions@1", () => {
  const input = { siteId: "s1" };

  test("GET /sites/s1/submissions: what it sends and what it answers", async () => {
    const out = await listSubmissions(input as any, ctx());
    expect(out).toEqual({ submissions: [ { id: "f1", email: "ada@example.com", name: "Ada", data: { message: "Hi" }, createdAt: "2026-01-01T00:00:00Z" } ] } as any);
    fits(out, listSubmissionsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/sites/s1/submissions");
    expect(Object.fromEntries(req.query)).toEqual({ per_page: "50" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [startBuild, { siteId: "s1", clearCache: true }, startBuildContract, "/sites/s1/builds"],
  [listDeploys, { siteId: "s1", production: true }, listDeploysContract, "/sites/s1/deploys"],
  [restoreDeploy, { siteId: "s1", deployId: "d1" }, restoreDeployContract, "/sites/s1/deploys/d1/restore"],
  [listSubmissions, { siteId: "s1" }, listSubmissionsContract, "/sites/s1/submissions"],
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
    const e: any = await run(input, ctx({ connections: { netlify: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
