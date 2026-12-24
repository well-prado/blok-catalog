// The taiga nodes against the fake Taiga: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createUserStory from "../nodes/v1/taiga/create-user-story/create-user-story";
import createUserStoryContract from "../nodes/v1/taiga/create-user-story/create-user-story.contract.json";
import listUserStories from "../nodes/v1/taiga/list-user-stories/list-user-stories";
import listUserStoriesContract from "../nodes/v1/taiga/list-user-stories/list-user-stories.contract.json";
import updateUserStory from "../nodes/v1/taiga/update-user-story/update-user-story";
import updateUserStoryContract from "../nodes/v1/taiga/update-user-story/update-user-story.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { username: "fake-taiga-username", password: "fake-taiga-password" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { taiga: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("taiga/create-user-story@1", () => {
  const input = { projectId: 3, subject: "Login", tags: [ "web" ] };

  test("POST /userstories: what it sends and what it answers", async () => {
    const out = await createUserStory(input as any, ctx());
    expect(out).toEqual({ status: "created", story: { id: "1", ref: 12, subject: "Login", projectId: "3", statusId: "2", status: "New", closed: false, assignedTo: null, tags: [ "web" ] } } as any);
    fits(out, createUserStoryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/userstories");
    expect(req.body).toEqual({ project: 3, subject: "Login", tags: [ "web" ] });
    expect(req.headers.get("authorization")).toBe("Bearer session");
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createUserStory(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createUserStoryContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("taiga/list-user-stories@1", () => {
  const input = { projectId: 3, closed: false };

  test("GET /userstories: what it sends and what it answers", async () => {
    const out = await listUserStories(input as any, ctx());
    expect(out).toEqual({ stories: [ { id: "1", ref: 12, subject: "Login", projectId: "3", statusId: "2", status: "New", closed: false, assignedTo: null, tags: [ "web" ] } ], total: 1 } as any);
    fits(out, listUserStoriesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/userstories");
    expect(Object.fromEntries(req.query)).toEqual({ project: "3", status__is_closed: "false" });
  });
});

describe("taiga/update-user-story@1", () => {
  const input = { id: "1", statusId: 2, comment: "Done" };

  test("PATCH /userstories/1: what it sends and what it answers", async () => {
    const out = await updateUserStory(input as any, ctx());
    expect(out).toEqual({ story: { id: "1", ref: 12, subject: "Login", projectId: "3", statusId: "2", status: "New", closed: false, assignedTo: null, tags: [ "web" ] } } as any);
    fits(out, updateUserStoryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/userstories/1");
    expect(req.body).toEqual({ version: 4, status: 2, comment: "Done" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createUserStory, { projectId: 3, subject: "Login", tags: [ "web" ] }, createUserStoryContract, "/userstories"],
  [listUserStories, { projectId: 3, closed: false }, listUserStoriesContract, "/userstories"],
  [updateUserStory, { id: "1", statusId: 2, comment: "Done" }, updateUserStoryContract, "/userstories/1"],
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
    const e: any = await run(input, ctx({ connections: { taiga: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
