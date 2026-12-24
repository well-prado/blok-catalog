// The google-business nodes against the fake Google Business Profile: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listAccounts from "../nodes/v1/google-business/list-accounts/list-accounts";
import listAccountsContract from "../nodes/v1/google-business/list-accounts/list-accounts.contract.json";
import listLocations from "../nodes/v1/google-business/list-locations/list-locations";
import listLocationsContract from "../nodes/v1/google-business/list-locations/list-locations.contract.json";
import listReviews from "../nodes/v1/google-business/list-reviews/list-reviews";
import listReviewsContract from "../nodes/v1/google-business/list-reviews/list-reviews.contract.json";
import replyReview from "../nodes/v1/google-business/reply-review/reply-review";
import replyReviewContract from "../nodes/v1/google-business/reply-review/reply-review.contract.json";
import createPost from "../nodes/v1/google-business/create-post/create-post";
import createPostContract from "../nodes/v1/google-business/create-post/create-post.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-business-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-business/list-accounts@1", () => {
  const input = {};

  test("GET /v1/accounts: what it sends and what it answers", async () => {
    const out = await listAccounts(input as any, ctx());
    expect(out).toEqual({ accounts: [ { id: "accounts/1", name: "Acme", type: "LOCATION_GROUP" } ], cursor: null } as any);
    fits(out, listAccountsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/accounts");
  });
});

describe("google-business/list-locations@1", () => {
  const input = { account: "accounts/1" };

  test("GET /v1/accounts/1/locations: what it sends and what it answers", async () => {
    const out = await listLocations(input as any, ctx());
    expect(out).toEqual({ locations: [ { id: "locations/2", title: "Acme", storeCode: null, phone: "+55 11 4000-0000", website: null, address: "Rua A, 1, São Paulo, BR", mapsUrl: "https://maps.google.com/x", reviewUrl: null } ], cursor: null } as any);
    fits(out, listLocationsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/accounts/1/locations");
    expect(Object.fromEntries(req.query)).toEqual({ readMask: "name,title,storeCode,phoneNumbers,websiteUri,storefrontAddress,metadata", pageSize: "50" });
  });
});

describe("google-business/list-reviews@1", () => {
  const input = { account: "accounts/1", location: "locations/2" };

  test("GET /v4/accounts/1/locations/2/reviews: what it sends and what it answers", async () => {
    const out = await listReviews(input as any, ctx());
    expect(out).toEqual({ reviews: [ { id: "r1", stars: 4, comment: "Good", author: "Bia", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", reply: null } ], average: 4, total: 1, cursor: null } as any);
    fits(out, listReviewsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v4/accounts/1/locations/2/reviews");
    expect(Object.fromEntries(req.query)).toEqual({ pageSize: "50" });
  });
});

describe("google-business/reply-review@1", () => {
  const input = { account: "accounts/1", location: "locations/2", reviewId: "r1", text: "Thank you!" };

  test("PUT /v4/accounts/1/locations/2/reviews/r1/reply: what it sends and what it answers", async () => {
    const out = await replyReview(input as any, ctx());
    expect(out).toEqual({ repliedAt: "2026-01-01T00:00:00Z" } as any);
    fits(out, replyReviewContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/v4/accounts/1/locations/2/reviews/r1/reply");
    expect(req.body).toEqual({ comment: "Thank you!" });
  });
});

describe("google-business/create-post@1", () => {
  const input = { account: "accounts/1", location: "locations/2", text: "Open on Sunday", button: { action: "LEARN_MORE", url: "https://acme.com" } };

  test("POST /v4/accounts/1/locations/2/localPosts: what it sends and what it answers", async () => {
    const out = await createPost(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "accounts/1/locations/2/localPosts/9", url: "https://local.google.com/x" } as any);
    fits(out, createPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v4/accounts/1/locations/2/localPosts");
    expect(req.body).toEqual({ topicType: "STANDARD", summary: "Open on Sunday", callToAction: { actionType: "LEARN_MORE", url: "https://acme.com" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createPost(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createPostContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("without apiBase each path goes to its own Google host", async () => {
    const { call } = await import("../nodes/v1/google-business/lib/client");
    const asked: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: any) => (asked.push(new URL(String(url)).host), Response.json({}))) as any;
    try {
      const c = { connections: { google: { accessToken: "t" } } } as any;
      for (const path of ["/v4/accounts/1/locations/2/reviews", "/v1/accounts", "/v1/accounts/1/locations"]) await call(c, "GET", path);
    } finally {
      globalThis.fetch = real;
    }
    expect(asked).toEqual(["mybusiness.googleapis.com", "mybusinessaccountmanagement.googleapis.com", "mybusinessbusinessinformation.googleapis.com"]);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listAccounts, {}, listAccountsContract, "/v1/accounts"],
  [listLocations, { account: "accounts/1" }, listLocationsContract, "/v1/accounts/1/locations"],
  [listReviews, { account: "accounts/1", location: "locations/2" }, listReviewsContract, "/v4/accounts/1/locations/2/reviews"],
  [replyReview, { account: "accounts/1", location: "locations/2", reviewId: "r1", text: "Thank you!" }, replyReviewContract, "/v4/accounts/1/locations/2/reviews/r1/reply"],
  [createPost, { account: "accounts/1", location: "locations/2", text: "Open on Sunday", button: { action: "LEARN_MORE", url: "https://acme.com" } }, createPostContract, "/v4/accounts/1/locations/2/localPosts"],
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
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
