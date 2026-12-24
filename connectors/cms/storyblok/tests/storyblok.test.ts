// The storyblok nodes against the fake Storyblok: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createStory from "../nodes/v1/storyblok/create-story/create-story";
import createStoryContract from "../nodes/v1/storyblok/create-story/create-story.contract.json";
import updateStory from "../nodes/v1/storyblok/update-story/update-story";
import updateStoryContract from "../nodes/v1/storyblok/update-story/update-story.contract.json";
import listStories from "../nodes/v1/storyblok/list-stories/list-stories";
import listStoriesContract from "../nodes/v1/storyblok/list-stories/list-stories.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-storyblok-token", spaceId: "288" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { storyblok: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("storyblok/create-story@1", () => {
  const input = { name: "Hello", slug: "hello", content: { component: "page", body: [] }, publish: true };

  test("POST /v1/spaces/288/stories: what it sends and what it answers", async () => {
    const out = await createStory(input as any, ctx());
    expect(out).toEqual({ status: "created", story: { id: "13", name: "Hello", slug: "blog/hello", published: true, updatedAt: "2026-01-01T00:00:00Z" } } as any);
    fits(out, createStoryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/spaces/288/stories");
    expect(req.body).toEqual({ story: { name: "Hello", slug: "hello", content: { component: "page", body: [] } }, publish: 1 });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createStory(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createStoryContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("storyblok/update-story@1", () => {
  const input = { id: "13", name: "Hello" };

  test("PUT /v1/spaces/288/stories/13: what it sends and what it answers", async () => {
    const out = await updateStory(input as any, ctx());
    expect(out).toEqual({ story: { id: "13", name: "Hello", slug: "blog/hello", published: true, updatedAt: "2026-01-01T00:00:00Z" } } as any);
    fits(out, updateStoryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/v1/spaces/288/stories/13");
    expect(req.body).toEqual({ story: { name: "Hello" } });
  });
});

describe("storyblok/list-stories@1", () => {
  const input = { startsWith: "blog/" };

  test("GET /v1/spaces/288/stories: what it sends and what it answers", async () => {
    const out = await listStories(input as any, ctx());
    expect(out).toEqual({ stories: [ { id: "13", name: "Hello", slug: "blog/hello", published: true, updatedAt: "2026-01-01T00:00:00Z" } ], total: 1 } as any);
    fits(out, listStoriesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/spaces/288/stories");
    expect(Object.fromEntries(req.query)).toEqual({ starts_with: "blog/", story_only: "true", per_page: "25" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createStory, { name: "Hello", slug: "hello", content: { component: "page", body: [] }, publish: true }, createStoryContract, "/v1/spaces/288/stories"],
  [updateStory, { id: "13", name: "Hello" }, updateStoryContract, "/v1/spaces/288/stories/13"],
  [listStories, { startsWith: "blog/" }, listStoriesContract, "/v1/spaces/288/stories"],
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
    const e: any = await run(input, ctx({ connections: { storyblok: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
