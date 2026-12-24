// The apify nodes against the fake Apify: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import runActor from "../nodes/v1/apify/run-actor/run-actor";
import runActorContract from "../nodes/v1/apify/run-actor/run-actor.contract.json";
import getRun from "../nodes/v1/apify/get-run/get-run";
import getRunContract from "../nodes/v1/apify/get-run/get-run.contract.json";
import listItems from "../nodes/v1/apify/list-items/list-items";
import listItemsContract from "../nodes/v1/apify/list-items/list-items.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-apify-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { apify: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("apify/run-actor@1", () => {
  const input = { actor: "apify/website-content-crawler", input: { startUrls: [ { url: "https://example.com" } ] }, waitSeconds: 30 };

  test("POST /actors/apify~website-content-crawler/runs: what it sends and what it answers", async () => {
    const out = await runActor(input as any, ctx());
    expect(out).toEqual({ status: "started", runId: "r1", state: "running", message: "Crawled 1/5 pages", datasetId: "d1", storeId: "k1", costUsd: 0.01 } as any);
    fits(out, runActorContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/actors/apify~website-content-crawler/runs");
    expect(Object.fromEntries(req.query)).toEqual({ waitForFinish: "30" });
    expect(req.body).toEqual({ startUrls: [ { url: "https://example.com" } ] });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await runActor(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, runActorContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a webhook for every way the run can end", async () => {
    await runActor({ actor: "apify/website-content-crawler", webhookUrl: "https://app/hook" }, ctx());
    const [hook] = JSON.parse(Buffer.from(fake.requests[0]!.query.get("webhooks")!, "base64").toString());
    expect(hook).toEqual({ eventTypes: ["ACTOR.RUN.SUCCEEDED", "ACTOR.RUN.FAILED", "ACTOR.RUN.TIMED_OUT", "ACTOR.RUN.ABORTED"], requestUrl: "https://app/hook" });
  });
});

describe("apify/get-run@1", () => {
  const input = { runId: "r1", waitSeconds: 10 };

  test("GET /actor-runs/r1: what it sends and what it answers", async () => {
    const out = await getRun(input as any, ctx());
    expect(out).toEqual({ runId: "r1", state: "timed_out", message: "Crawled 1/5 pages", datasetId: "d1", storeId: "k1", costUsd: 0.01 } as any);
    fits(out, getRunContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/actor-runs/r1");
    expect(Object.fromEntries(req.query)).toEqual({ waitForFinish: "10" });
  });
});

describe("apify/list-items@1", () => {
  const input = { datasetId: "d1", limit: 1, fields: [ "title" ] };

  test("GET /datasets/d1/items: what it sends and what it answers", async () => {
    const out = await listItems(input as any, ctx());
    expect(out).toEqual({ items: [ { title: "Hi" } ], total: 2, nextOffset: 1 } as any);
    fits(out, listItemsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/datasets/d1/items");
    expect(Object.fromEntries(req.query)).toEqual({ format: "json", limit: "1", offset: "0", fields: "title" });
  });

  test("the last page", async () => {
    expect((await listItems({ datasetId: "d1", limit: 1, offset: 1 }, ctx())).nextOffset).toBeNull();
    expect((await listItems({ datasetId: "d1" }, ctx())).nextOffset).toBeNull();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [runActor, { actor: "apify/website-content-crawler", input: { startUrls: [ { url: "https://example.com" } ] }, waitSeconds: 30 }, runActorContract, "/actors/apify~website-content-crawler/runs"],
  [getRun, { runId: "r1", waitSeconds: 10 }, getRunContract, "/actor-runs/r1"],
  [listItems, { datasetId: "d1", limit: 1, fields: [ "title" ] }, listItemsContract, "/datasets/d1/items"],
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
    const e: any = await run(input, ctx({ connections: { apify: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
