// The heygen nodes against the fake HeyGen: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createVideo from "../nodes/v1/heygen/create-video/create-video";
import createVideoContract from "../nodes/v1/heygen/create-video/create-video.contract.json";
import getVideo from "../nodes/v1/heygen/get-video/get-video";
import getVideoContract from "../nodes/v1/heygen/get-video/get-video.contract.json";
import translateVideo from "../nodes/v1/heygen/translate-video/translate-video";
import translateVideoContract from "../nodes/v1/heygen/translate-video/translate-video.contract.json";
import getTranslation from "../nodes/v1/heygen/get-translation/get-translation";
import getTranslationContract from "../nodes/v1/heygen/get-translation/get-translation.contract.json";
import listAvatars from "../nodes/v1/heygen/list-avatars/list-avatars";
import listAvatarsContract from "../nodes/v1/heygen/list-avatars/list-avatars.contract.json";
import listVoices from "../nodes/v1/heygen/list-voices/list-voices";
import listVoicesContract from "../nodes/v1/heygen/list-voices/list-voices.contract.json";
import verifyWebhook from "../nodes/v1/heygen/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/heygen/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-heygen-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { heygen: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("heygen/create-video@1", () => {
  const input = { avatarId: "look_1", script: "Hi, Ana!", voiceId: "voice_1", aspectRatio: "9:16", backgroundColor: "#ffffff" };

  test("POST /videos: what it sends and what it answers", async () => {
    const out = await createVideo(input as any, ctx());
    expect(out).toEqual({ videoId: "v1" } as any);
    fits(out, createVideoContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/videos");
    expect(req.body).toEqual({ type: "avatar", avatar_id: "look_1", script: "Hi, Ana!", voice_id: "voice_1", aspect_ratio: "9:16", background: { type: "color", value: "#ffffff" } });
    expect(req.headers.get("idempotency-key")).toBe("run_1:step");
  });

  test("a photo and an audio", async () => {
    await createVideo({ imageUrl: "https://example.com/ana.png", audioUrl: "https://example.com/hi.mp3", captions: true }, ctx());
    expect(fake.requests[0]!.body).toEqual({ type: "image", image: { type: "url", url: "https://example.com/ana.png" }, audio_url: "https://example.com/hi.mp3", caption: { file_format: "srt" } });
  });

  test("a spent quota comes as a 429: quota_exceeded", async () => {
    fake.script({ path: "/videos", status: 429, body: { error: { code: "quota_exceeded", message: "spent" } } });
    expect((await failure(createVideo(input as any, ctx()), createVideoContract, conn)).code).toBe("quota_exceeded");
  });
});

describe("heygen/get-video@1", () => {
  const input = { videoId: "v1" };

  test("GET /videos/v1: what it sends and what it answers", async () => {
    const out = await getVideo(input as any, ctx());
    expect(out).toEqual({ videoId: "v1", state: "completed", videoUrl: "https://files.heygen.ai/v1.mp4", thumbnailUrl: "https://files.heygen.ai/v1.jpg", subtitleUrl: null, durationSeconds: 12.5, error: null } as any);
    fits(out, getVideoContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/videos/v1");
  });
});

describe("heygen/translate-video@1", () => {
  const input = { videoUrl: "https://example.com/a.mp4", languages: [ "Spanish" ], mode: "precision" };

  test("POST /video-translations: what it sends and what it answers", async () => {
    const out = await translateVideo(input as any, ctx());
    expect(out).toEqual({ translationIds: [ "t1" ] } as any);
    fits(out, translateVideoContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/video-translations");
    expect(req.body).toEqual({ video: { type: "url", url: "https://example.com/a.mp4" }, output_languages: [ "Spanish" ], mode: "precision" });
    expect(req.headers.get("idempotency-key")).toBe("run_1:step");
  });
});

describe("heygen/get-translation@1", () => {
  const input = { translationId: "t1" };

  test("GET /video-translations/t1: what it sends and what it answers", async () => {
    const out = await getTranslation(input as any, ctx());
    expect(out).toEqual({ translationId: "t1", state: "failed", language: "Spanish", videoUrl: null, audioUrl: null, subtitleUrl: null, error: "No speech found" } as any);
    fits(out, getTranslationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/video-translations/t1");
  });
});

describe("heygen/list-avatars@1", () => {
  const input = { ownership: "public", limit: 20 };

  test("GET /avatars/looks: what it sends and what it answers", async () => {
    const out = await listAvatars(input as any, ctx());
    expect(out).toEqual({ avatars: [ { avatarId: "look_1", name: "Ana", type: "studio_avatar", gender: "female", defaultVoiceId: "voice_1", previewUrl: "https://files.heygen.ai/ana.png" } ], cursor: "n1" } as any);
    fits(out, listAvatarsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/avatars/looks");
    expect(Object.fromEntries(req.query)).toEqual({ ownership: "public", limit: "20" });
  });
});

describe("heygen/list-voices@1", () => {
  const input = { language: "pt", limit: 10 };

  test("GET /models/audio/voices: what it sends and what it answers", async () => {
    const out = await listVoices(input as any, ctx());
    expect(out).toEqual({ voices: [ { voiceId: "voice_1", name: "Bia", language: "pt", locale: "pt-BR", gender: "female", previewUrl: null } ], cursor: null } as any);
    fits(out, listVoicesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/models/audio/voices");
    expect(Object.fromEntries(req.query)).toEqual({ type: "public", language: "pt", limit: "10" });
  });
});

describe("heygen/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { heygen: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"336703b7e74c1fdcdd5aeb2ecbbf747a1b4c5f1cef956e76cbf66a33528d4501","body":"{\"event_type\":\"avatar_video.success\",\"event_data\":{\"video_id\":\"v1\",\"url\":\"https://files.heygen.ai/v1.mp4\",\"callback_id\":\"order-1\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"avatar_video.success","videoId":"v1","videoUrl":"https://files.heygen.ai/v1.mp4","reference":"order-1","data":{"video_id":"v1","url":"https://files.heygen.ai/v1.mp4","callback_id":"order-1"}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createVideo, { avatarId: "look_1", script: "Hi, Ana!", voiceId: "voice_1", aspectRatio: "9:16", backgroundColor: "#ffffff" }, createVideoContract, "/videos"],
  [getVideo, { videoId: "v1" }, getVideoContract, "/videos/v1"],
  [translateVideo, { videoUrl: "https://example.com/a.mp4", languages: [ "Spanish" ], mode: "precision" }, translateVideoContract, "/video-translations"],
  [getTranslation, { translationId: "t1" }, getTranslationContract, "/video-translations/t1"],
  [listAvatars, { ownership: "public", limit: 20 }, listAvatarsContract, "/avatars/looks"],
  [listVoices, { language: "pt", limit: 10 }, listVoicesContract, "/models/audio/voices"],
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
    const e: any = await run(input, ctx({ connections: { heygen: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
