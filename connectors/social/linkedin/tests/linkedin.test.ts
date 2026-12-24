// The linkedin nodes against the fake LinkedIn: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createPost from "../nodes/v1/linkedin/create-post/create-post";
import createPostContract from "../nodes/v1/linkedin/create-post/create-post.contract.json";
import deletePost from "../nodes/v1/linkedin/delete-post/delete-post";
import deletePostContract from "../nodes/v1/linkedin/delete-post/delete-post.contract.json";
import getProfile from "../nodes/v1/linkedin/get-profile/get-profile";
import getProfileContract from "../nodes/v1/linkedin/get-profile/get-profile.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-linkedin-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { linkedin: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("linkedin/create-post@1", () => {
  const input = { author: "urn:li:organization:5515715", text: "BLOK 3 (beta) is out #blok" };

  test("POST /rest/posts: what it sends and what it answers", async () => {
    const out = await createPost(input as any, ctx());
    expect(out).toEqual({ status: "posted", id: "urn:li:share:684", url: "https://www.linkedin.com/feed/update/urn:li:share:684" } as any);
    fits(out, createPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/rest/posts");
    expect(req.body).toEqual({ author: "urn:li:organization:5515715", commentary: "BLOK 3 \\(beta\\) is out #blok", visibility: "PUBLIC", distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] }, lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false });
    expect(req.headers.get("linkedin-version")).toBe("202611");
    expect(req.headers.get("x-restli-protocol-version")).toBe("2.0.0");
  });

  test("a step that has started before sends nothing: maybe_posted", async () => {
    const out = await createPost(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_posted");
    fits(out, createPostContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("linkedin/delete-post@1", () => {
  const input = { postId: "urn:li:share:684" };

  test("DELETE /rest/posts/urn%3Ali%3Ashare%3A684: what it sends and what it answers", async () => {
    const out = await deletePost(input as any, ctx());
    expect(out).toEqual({ id: "urn:li:share:684" } as any);
    fits(out, deletePostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/rest/posts/urn%3Ali%3Ashare%3A684");
  });
});

describe("linkedin/get-profile@1", () => {
  const input = {};

  test("GET /v2/userinfo: what it sends and what it answers", async () => {
    const out = await getProfile(input as any, ctx());
    expect(out).toEqual({ author: "urn:li:person:782bbtaQ", name: "Ada Lovelace", email: null } as any);
    fits(out, getProfileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/userinfo");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createPost, { author: "urn:li:organization:5515715", text: "BLOK 3 (beta) is out #blok" }, createPostContract, "/rest/posts"],
  [deletePost, { postId: "urn:li:share:684" }, deletePostContract, "/rest/posts/urn%3Ali%3Ashare%3A684"],
  [getProfile, {}, getProfileContract, "/v2/userinfo"],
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
    const e: any = await run(input, ctx({ connections: { linkedin: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
