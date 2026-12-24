// The rekognition nodes against the fake Amazon Rekognition: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import detectLabels from "../nodes/v1/rekognition/detect-labels/detect-labels";
import detectLabelsContract from "../nodes/v1/rekognition/detect-labels/detect-labels.contract.json";
import moderateImage from "../nodes/v1/rekognition/moderate-image/moderate-image";
import moderateImageContract from "../nodes/v1/rekognition/moderate-image/moderate-image.contract.json";
import compareFaces from "../nodes/v1/rekognition/compare-faces/compare-faces";
import compareFacesContract from "../nodes/v1/rekognition/compare-faces/compare-faces.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { region: "us-east-1", accessKeyId: "fake-rekognition-accesskeyid", secretAccessKey: "fake-rekognition-secretaccesskey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { rekognition: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("rekognition/detect-labels@1", () => {
  const input = { contentBase64: "b2k=" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await detectLabels(input as any, ctx());
    expect(out).toEqual({ labels: [ { name: "Dog", confidence: 98.5, parents: [ "Animal" ] } ] } as any);
    fits(out, detectLabelsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ Image: { Bytes: "b2k=" }, MaxLabels: 20 });
    expect(req.headers.get("x-amz-target")).toBe("RekognitionService.DetectLabels");
  });

  test.each([
    ["ThrottlingException", "rate_limited"],
    ["AccessDeniedException", "forbidden"],
    ["UnrecognizedClientException", "unauthorized"],
    ["ResourceNotFoundException", "not_found"],
  ])("HTTP 400 with %s: %s", async (type, code) => {
    fake.script({ path: "/", status: 400, body: { __type: `com.amazonaws#${type}`, message: "no" } });
    expect((await failure(detectLabels(input as any, ctx()), detectLabelsContract, conn)).code).toBe(code);
  });
});

describe("rekognition/moderate-image@1", () => {
  const input = { s3: { bucket: "b", key: "a.png" }, minConfidence: 80 };

  test("POST /: what it sends and what it answers", async () => {
    const out = await moderateImage(input as any, ctx());
    expect(out).toEqual({ flagged: true, labels: [ { name: "Weapons", parent: "Violence", confidence: 91.5 } ] } as any);
    fits(out, moderateImageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ Image: { S3Object: { Bucket: "b", Name: "a.png" } }, MinConfidence: 80 });
    expect(req.headers.get("x-amz-target")).toBe("RekognitionService.DetectModerationLabels");
  });
});

describe("rekognition/compare-faces@1", () => {
  const input = { source: { contentBase64: "b2k=" }, target: { contentBase64: "b2k=" } };

  test("POST /: what it sends and what it answers", async () => {
    const out = await compareFaces(input as any, ctx());
    expect(out).toEqual({ matches: [ 97.5 ], otherFaces: 1 } as any);
    fits(out, compareFacesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ SourceImage: { Bytes: "b2k=" }, TargetImage: { Bytes: "b2k=" } });
    expect(req.headers.get("x-amz-target")).toBe("RekognitionService.CompareFaces");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [detectLabels, { contentBase64: "b2k=" }, detectLabelsContract, "/"],
  [moderateImage, { s3: { bucket: "b", key: "a.png" }, minConfidence: 80 }, moderateImageContract, "/"],
  [compareFaces, { source: { contentBase64: "b2k=" }, target: { contentBase64: "b2k=" } }, compareFacesContract, "/"],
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
    const e: any = await run(input, ctx({ connections: { rekognition: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
