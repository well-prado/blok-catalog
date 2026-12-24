// The vero nodes against the fake Vero: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertUser from "../nodes/v1/vero/upsert-user/upsert-user";
import upsertUserContract from "../nodes/v1/vero/upsert-user/upsert-user.contract.json";
import trackEvent from "../nodes/v1/vero/track-event/track-event";
import trackEventContract from "../nodes/v1/vero/track-event/track-event.contract.json";
import editTags from "../nodes/v1/vero/edit-tags/edit-tags";
import editTagsContract from "../nodes/v1/vero/edit-tags/edit-tags.contract.json";
import unsubscribeUser from "../nodes/v1/vero/unsubscribe-user/unsubscribe-user";
import unsubscribeUserContract from "../nodes/v1/vero/unsubscribe-user/unsubscribe-user.contract.json";
import resubscribeUser from "../nodes/v1/vero/resubscribe-user/resubscribe-user";
import resubscribeUserContract from "../nodes/v1/vero/resubscribe-user/resubscribe-user.contract.json";
import deleteUser from "../nodes/v1/vero/delete-user/delete-user";
import deleteUserContract from "../nodes/v1/vero/delete-user/delete-user.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-vero-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { vero: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("vero/upsert-user@1", () => {
  const input = { userId: "u1", email: "ana@example.com", properties: { plan: "pro" } };

  test("POST /users/track: what it sends and what it answers", async () => {
    const out = await upsertUser(input as any, ctx());
    expect(out).toEqual({ status: "saved" } as any);
    fits(out, upsertUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/users/track");
    expect(req.body).toEqual({ auth_token: "fake-vero-apikey", id: "u1", email: "ana@example.com", data: { plan: "pro" } });
  });
});

describe("vero/track-event@1", () => {
  const input = { userId: "u1", event: "Bought", data: { product: "Shirt" } };

  test("POST /events/track: what it sends and what it answers", async () => {
    const out = await trackEvent(input as any, ctx());
    expect(out).toEqual({ status: "tracked" } as any);
    fits(out, trackEventContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/events/track");
    expect(req.body).toEqual({ auth_token: "fake-vero-apikey", identity: { id: "u1" }, event_name: "Bought", data: { product: "Shirt" } });
  });

  test("a step that has started before sends nothing: maybe_tracked", async () => {
    const out = await trackEvent(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_tracked");
    fits(out, trackEventContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("vero/edit-tags@1", () => {
  const input = { userId: "u1", add: [ "vip" ] };

  test("PUT /users/tags/edit: what it sends and what it answers", async () => {
    const out = await editTags(input as any, ctx());
    expect(out).toEqual({ status: "saved" } as any);
    fits(out, editTagsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/users/tags/edit");
    expect(req.body).toEqual({ auth_token: "fake-vero-apikey", id: "u1", add: [ "vip" ], remove: [] });
  });
});

describe("vero/unsubscribe-user@1", () => {
  const input = { userId: "u1" };

  test("POST /users/unsubscribe: what it sends and what it answers", async () => {
    const out = await unsubscribeUser(input as any, ctx());
    expect(out).toEqual({ status: "unsubscribed" } as any);
    fits(out, unsubscribeUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/users/unsubscribe");
    expect(req.body).toEqual({ auth_token: "fake-vero-apikey", id: "u1" });
  });
});

describe("vero/resubscribe-user@1", () => {
  const input = { userId: "u1" };

  test("POST /users/resubscribe: what it sends and what it answers", async () => {
    const out = await resubscribeUser(input as any, ctx());
    expect(out).toEqual({ status: "subscribed" } as any);
    fits(out, resubscribeUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/users/resubscribe");
    expect(req.body).toEqual({ auth_token: "fake-vero-apikey", id: "u1" });
  });
});

describe("vero/delete-user@1", () => {
  const input = { userId: "u1" };

  test("POST /users/delete: what it sends and what it answers", async () => {
    const out = await deleteUser(input as any, ctx());
    expect(out).toEqual({ status: "deleted" } as any);
    fits(out, deleteUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/users/delete");
    expect(req.body).toEqual({ auth_token: "fake-vero-apikey", id: "u1" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertUser, { userId: "u1", email: "ana@example.com", properties: { plan: "pro" } }, upsertUserContract, "/users/track"],
  [trackEvent, { userId: "u1", event: "Bought", data: { product: "Shirt" } }, trackEventContract, "/events/track"],
  [editTags, { userId: "u1", add: [ "vip" ] }, editTagsContract, "/users/tags/edit"],
  [unsubscribeUser, { userId: "u1" }, unsubscribeUserContract, "/users/unsubscribe"],
  [resubscribeUser, { userId: "u1" }, resubscribeUserContract, "/users/resubscribe"],
  [deleteUser, { userId: "u1" }, deleteUserContract, "/users/delete"],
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
    const e: any = await run(input, ctx({ connections: { vero: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
