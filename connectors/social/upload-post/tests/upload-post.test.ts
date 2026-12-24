// The upload-post nodes against the fake Upload-Post: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import publishText from "../nodes/v1/upload-post/publish-text/publish-text";
import publishTextContract from "../nodes/v1/upload-post/publish-text/publish-text.contract.json";
import publishPhotos from "../nodes/v1/upload-post/publish-photos/publish-photos";
import publishPhotosContract from "../nodes/v1/upload-post/publish-photos/publish-photos.contract.json";
import publishVideo from "../nodes/v1/upload-post/publish-video/publish-video";
import publishVideoContract from "../nodes/v1/upload-post/publish-video/publish-video.contract.json";
import getStatus from "../nodes/v1/upload-post/get-status/get-status";
import getStatusContract from "../nodes/v1/upload-post/get-status/get-status.contract.json";
import cancelScheduled from "../nodes/v1/upload-post/cancel-scheduled/cancel-scheduled";
import cancelScheduledContract from "../nodes/v1/upload-post/cancel-scheduled/cancel-scheduled.contract.json";
import listProfiles from "../nodes/v1/upload-post/list-profiles/list-profiles";
import listProfilesContract from "../nodes/v1/upload-post/list-profiles/list-profiles.contract.json";
import verifyWebhook from "../nodes/v1/upload-post/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/upload-post/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-upload-post-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "upload-post": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("upload-post/publish-text@1", () => {
  const input = { profile: "loja", platforms: [ "x", "linkedin" ], text: "Oi", reference: "order-1", options: { linkedin_title: "Olá" } };

  test("POST /api/upload_text: what it sends and what it answers", async () => {
    const out = await publishText(input as any, ctx());
    expect(out).toEqual({ status: "started", requestId: "q1", jobId: null } as any);
    fits(out, publishTextContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/upload_text");
    expect(req.body).toEqual({ linkedin_title: "Olá", user: "loja", platform: [ "x", "linkedin" ], title: "Oi", external_id: "order-1", async_upload: true });
    expect(req.headers.get("idempotency-key")).toBe("run_1:step");
  });

  test("the month's posts are spent: quota_exceeded, not tried again", async () => {
    fake.script({ path: "/api/upload_text", status: 429, body: { success: false, message: "This upload would exceed your monthly limit.", usage: { count: 10, limit: 10 } } });
    expect((await failure(publishText(input as any, ctx()), publishTextContract, conn)).code).toBe("quota_exceeded");
  });
});

describe("upload-post/publish-photos@1", () => {
  const input = { profile: "loja", platforms: [ "instagram" ], photoUrls: [ "https://example.com/a.jpg" ], title: "Novo", scheduledAt: "2026-02-01T10:00:00", timezone: "America/Sao_Paulo" };

  test("POST /api/upload_photos: what it sends and what it answers", async () => {
    const out = await publishPhotos(input as any, ctx());
    expect(out).toEqual({ status: "scheduled", requestId: null, jobId: "j1" } as any);
    fits(out, publishPhotosContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/upload_photos");
    expect(req.body).toEqual({ user: "loja", platform: [ "instagram" ], title: "Novo", photos: [ "https://example.com/a.jpg" ], scheduled_date: "2026-02-01T10:00:00", timezone: "America/Sao_Paulo", async_upload: true });
  });
});

describe("upload-post/publish-video@1", () => {
  const input = { profile: "loja", platforms: [ "tiktok", "youtube" ], videoUrl: "https://example.com/a.mp4", title: "Novo", firstComment: "Link na bio" };

  test("POST /api/upload: what it sends and what it answers", async () => {
    const out = await publishVideo(input as any, ctx());
    expect(out).toEqual({ status: "started", requestId: "q2", jobId: null } as any);
    fits(out, publishVideoContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/upload");
    expect(req.body).toEqual({ user: "loja", platform: [ "tiktok", "youtube" ], title: "Novo", video: "https://example.com/a.mp4", first_comment: "Link na bio", async_upload: true });
  });
});

describe("upload-post/get-status@1", () => {
  const input = { requestId: "q1" };

  test("GET /api/uploadposts/status: what it sends and what it answers", async () => {
    const out = await getStatus(input as any, ctx());
    expect(out).toEqual({ state: "completed", finished: true, reference: "order-1", results: [ { platform: "x", success: true, url: "https://x.com/a/1", skipped: false, message: "Published" }, { platform: "linkedin", success: false, url: null, skipped: true, message: "Profile loja has no Linkedin account configured" } ] } as any);
    fits(out, getStatusContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/uploadposts/status");
    expect(Object.fromEntries(req.query)).toEqual({ request_id: "q1" });
  });
});

describe("upload-post/cancel-scheduled@1", () => {
  const input = { jobId: "j1" };

  test("DELETE /api/uploadposts/schedule/j1: what it sends and what it answers", async () => {
    const out = await cancelScheduled(input as any, ctx());
    expect(out).toEqual({ status: "canceled" } as any);
    fits(out, cancelScheduledContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/api/uploadposts/schedule/j1");
  });
});

describe("upload-post/list-profiles@1", () => {
  const input = {};

  test("GET /api/uploadposts/users: what it sends and what it answers", async () => {
    const out = await listProfiles(input as any, ctx());
    expect(out).toEqual({ profiles: [ { profile: "loja", accounts: [ { platform: "instagram", name: "loja.br" } ] } ] } as any);
    fits(out, listProfilesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/uploadposts/users");
  });
});

describe("upload-post/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { "upload-post": { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"sha256=c7612ab37d8f928f071b1bfc516febfd39d011389bf2b8133758959314f9b112","timestamp":"1770000000","body":"{\"event\":\"upload_completed\",\"request_id\":\"q1\",\"job_id\":null,\"external_id\":\"order-1\",\"profile_username\":\"loja\",\"platform\":\"instagram\",\"result\":{\"success\":true,\"url\":\"https://www.instagram.com/p/C1/\",\"error\":null}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"upload_completed","requestId":"q1","jobId":null,"reference":"order-1","profile":"loja","platform":"instagram","success":true,"url":"https://www.instagram.com/p/C1/","error":null,"event":{"event":"upload_completed","request_id":"q1","job_id":null,"external_id":"order-1","profile_username":"loja","platform":"instagram","result":{"success":true,"url":"https://www.instagram.com/p/C1/","error":null}}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature, an old one: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
    expect(await code({}, hookCtx({ now: 1770000605000 }))).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [publishText, { profile: "loja", platforms: [ "x", "linkedin" ], text: "Oi", reference: "order-1", options: { linkedin_title: "Olá" } }, publishTextContract, "/api/upload_text"],
  [publishPhotos, { profile: "loja", platforms: [ "instagram" ], photoUrls: [ "https://example.com/a.jpg" ], title: "Novo", scheduledAt: "2026-02-01T10:00:00", timezone: "America/Sao_Paulo" }, publishPhotosContract, "/api/upload_photos"],
  [publishVideo, { profile: "loja", platforms: [ "tiktok", "youtube" ], videoUrl: "https://example.com/a.mp4", title: "Novo", firstComment: "Link na bio" }, publishVideoContract, "/api/upload"],
  [getStatus, { requestId: "q1" }, getStatusContract, "/api/uploadposts/status"],
  [cancelScheduled, { jobId: "j1" }, cancelScheduledContract, "/api/uploadposts/schedule/j1"],
  [listProfiles, {}, listProfilesContract, "/api/uploadposts/users"],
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
    const e: any = await run(input, ctx({ connections: { "upload-post": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
