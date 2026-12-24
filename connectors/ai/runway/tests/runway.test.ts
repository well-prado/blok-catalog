// The runway nodes against the fake Runway: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import startVideo from "../nodes/v1/runway/start-video/start-video";
import startVideoContract from "../nodes/v1/runway/start-video/start-video.contract.json";
import startImage from "../nodes/v1/runway/start-image/start-image";
import startImageContract from "../nodes/v1/runway/start-image/start-image.contract.json";
import getTask from "../nodes/v1/runway/get-task/get-task";
import getTaskContract from "../nodes/v1/runway/get-task/get-task.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-runway-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { runway: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("runway/start-video@1", () => {
  const input = { model: "gen4.5", prompt: "a cat jumps", ratio: "1280:720", durationSeconds: 5, options: { seed: 7 } };

  test("POST /v1/text_to_video: what it sends and what it answers", async () => {
    const out = await startVideo(input as any, ctx());
    expect(out).toEqual({ status: "started", taskId: "t1", credits: 60 } as any);
    fits(out, startVideoContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/text_to_video");
    expect(req.body).toEqual({ model: "gen4.5", promptText: "a cat jumps", ratio: "1280:720", duration: 5, seed: 7 });
    expect(req.headers.get("x-runway-version")).toBe("2024-11-06");
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startVideo(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startVideoContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a picture goes to image_to_video", async () => {
    expect(await startVideo({ model: "gen4_turbo", imageUrl: "https://example.com/a.png", ratio: "1280:720" }, ctx())).toEqual({ status: "started", taskId: "t2", credits: null });
    expect(fake.requests[0]).toMatchObject({ path: "/v1/image_to_video", body: { model: "gen4_turbo", promptImage: "https://example.com/a.png", ratio: "1280:720" } });
  });
});

describe("runway/start-image@1", () => {
  const input = { model: "gen4_image", prompt: "a cat", ratio: "1024:1024", referenceImageUrls: [ "https://example.com/a.png" ] };

  test("POST /v1/text_to_image: what it sends and what it answers", async () => {
    const out = await startImage(input as any, ctx());
    expect(out).toEqual({ status: "started", taskId: "t1", credits: 5 } as any);
    fits(out, startImageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/text_to_image");
    expect(req.body).toEqual({ model: "gen4_image", promptText: "a cat", ratio: "1024:1024", referenceImages: [ { uri: "https://example.com/a.png" } ] });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startImage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startImageContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("runway/get-task@1", () => {
  const input = { taskId: "t1" };

  test("GET /v1/tasks/t1: what it sends and what it answers", async () => {
    const out = await getTask(input as any, ctx());
    expect(out).toEqual({ taskId: "t1", state: "succeeded", progress: null, files: [ "https://runway.example/a.mp4" ], error: null, errorCode: null } as any);
    fits(out, getTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/tasks/t1");
  });

  test("a task that failed, and one that waits its turn", async () => {
    fake.script({ path: "/v1/tasks/t1", status: 200, body: { id: "t1", status: "FAILED", failure: "Unsafe", failureCode: "SAFETY.INPUT.TEXT" } });
    expect(await getTask(input, ctx())).toMatchObject({ state: "failed", error: "Unsafe", errorCode: "SAFETY.INPUT.TEXT", files: [] });
    fake.script({ path: "/v1/tasks/t1", status: 200, body: { id: "t1", status: "THROTTLED" } });
    expect(await getTask(input, ctx())).toMatchObject({ state: "running" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [startVideo, { model: "gen4.5", prompt: "a cat jumps", ratio: "1280:720", durationSeconds: 5, options: { seed: 7 } }, startVideoContract, "/v1/text_to_video"],
  [startImage, { model: "gen4_image", prompt: "a cat", ratio: "1024:1024", referenceImageUrls: [ "https://example.com/a.png" ] }, startImageContract, "/v1/text_to_image"],
  [getTask, { taskId: "t1" }, getTaskContract, "/v1/tasks/t1"],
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
    const e: any = await run(input, ctx({ connections: { runway: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
