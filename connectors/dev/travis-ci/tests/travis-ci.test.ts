// The travis-ci nodes against the fake Travis CI: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import startBuild from "../nodes/v1/travis-ci/start-build/start-build";
import startBuildContract from "../nodes/v1/travis-ci/start-build/start-build.contract.json";
import listBuilds from "../nodes/v1/travis-ci/list-builds/list-builds";
import listBuildsContract from "../nodes/v1/travis-ci/list-builds/list-builds.contract.json";
import restartBuild from "../nodes/v1/travis-ci/restart-build/restart-build";
import restartBuildContract from "../nodes/v1/travis-ci/restart-build/restart-build.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-travis-ci-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "travis-ci": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("travis-ci/start-build@1", () => {
  const input = { repo: "acme/api", branch: "main" };

  test("POST /repo/acme%2Fapi/requests: what it sends and what it answers", async () => {
    const out = await startBuild(input as any, ctx());
    expect(out).toEqual({ status: "created", requestId: "44" } as any);
    fits(out, startBuildContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/repo/acme%2Fapi/requests");
    expect(req.body).toEqual({ request: { branch: "main" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await startBuild(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, startBuildContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("travis-ci/list-builds@1", () => {
  const input = { repo: "acme/api", branch: "main" };

  test("GET /repo/acme%2Fapi/builds: what it sends and what it answers", async () => {
    const out = await listBuilds(input as any, ctx());
    expect(out).toEqual({ builds: [ { id: "5", number: "12", state: "passed", event: "push", seconds: 60, branch: "main", startedAt: "2026-01-01T00:00:00Z", finishedAt: "2026-01-01T00:00:00Z" } ] } as any);
    fits(out, listBuildsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/repo/acme%2Fapi/builds");
    expect(Object.fromEntries(req.query)).toEqual({ "branch.name": "main", sort_by: "started_at:desc", limit: "25" });
  });
});

describe("travis-ci/restart-build@1", () => {
  const input = { id: "5" };

  test("POST /build/5/restart: what it sends and what it answers", async () => {
    const out = await restartBuild(input as any, ctx());
    expect(out).toEqual({ status: "created" } as any);
    fits(out, restartBuildContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/build/5/restart");
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await restartBuild(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, restartBuildContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [startBuild, { repo: "acme/api", branch: "main" }, startBuildContract, "/repo/acme%2Fapi/requests"],
  [listBuilds, { repo: "acme/api", branch: "main" }, listBuildsContract, "/repo/acme%2Fapi/builds"],
  [restartBuild, { id: "5" }, restartBuildContract, "/build/5/restart"],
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
    const e: any = await run(input, ctx({ connections: { "travis-ci": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
