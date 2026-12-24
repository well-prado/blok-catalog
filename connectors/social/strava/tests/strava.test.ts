// The strava nodes against the fake Strava: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listActivities from "../nodes/v1/strava/list-activities/list-activities";
import listActivitiesContract from "../nodes/v1/strava/list-activities/list-activities.contract.json";
import createActivity from "../nodes/v1/strava/create-activity/create-activity";
import createActivityContract from "../nodes/v1/strava/create-activity/create-activity.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-strava-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { strava: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("strava/list-activities@1", () => {
  const input = { after: 1767225600 };

  test("GET /athlete/activities: what it sends and what it answers", async () => {
    const out = await listActivities(input as any, ctx());
    expect(out).toEqual({ activities: [ { id: "12345678987654", name: "Morning Run", sport: "Run", distance: 5000.5, movingTime: 1500, elapsedTime: 1600, elevationGain: 20, startedAt: "2026-01-01T09:00:00Z" } ] } as any);
    fits(out, listActivitiesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/athlete/activities");
    expect(Object.fromEntries(req.query)).toEqual({ after: "1767225600", per_page: "30" });
  });
});

describe("strava/create-activity@1", () => {
  const input = { name: "Morning Run", sport: "Run", startedAt: "2026-01-01T06:00:00", elapsedTime: 1600, commute: true };

  test("POST /activities: what it sends and what it answers", async () => {
    const out = await createActivity(input as any, ctx());
    expect(out).toEqual({ status: "created", activity: { id: "12345678987654", name: "Morning Run", sport: "Run", distance: 5000.5, movingTime: 1500, elapsedTime: 1600, elevationGain: 20, startedAt: "2026-01-01T09:00:00Z" } } as any);
    fits(out, createActivityContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/activities");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ name: "Morning Run", sport_type: "Run", start_date_local: "2026-01-01T06:00:00", elapsed_time: "1600", commute: "1" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createActivity(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createActivityContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listActivities, { after: 1767225600 }, listActivitiesContract, "/athlete/activities"],
  [createActivity, { name: "Morning Run", sport: "Run", startedAt: "2026-01-01T06:00:00", elapsedTime: 1600, commute: true }, createActivityContract, "/activities"],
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
    const e: any = await run(input, ctx({ connections: { strava: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
