// The llamaparse nodes against the fake LlamaParse: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import uploadFile from "../nodes/v1/llamaparse/upload-file/upload-file";
import uploadFileContract from "../nodes/v1/llamaparse/upload-file/upload-file.contract.json";
import startParse from "../nodes/v1/llamaparse/start-parse/start-parse";
import startParseContract from "../nodes/v1/llamaparse/start-parse/start-parse.contract.json";
import getParse from "../nodes/v1/llamaparse/get-parse/get-parse";
import getParseContract from "../nodes/v1/llamaparse/get-parse/get-parse.contract.json";
import startExtract from "../nodes/v1/llamaparse/start-extract/start-extract";
import startExtractContract from "../nodes/v1/llamaparse/start-extract/start-extract.contract.json";
import getExtract from "../nodes/v1/llamaparse/get-extract/get-extract";
import getExtractContract from "../nodes/v1/llamaparse/get-extract/get-extract.contract.json";
import verifyWebhook from "../nodes/v1/llamaparse/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/llamaparse/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-llamaparse-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { llamaparse: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("llamaparse/upload-file@1", () => {
  const input = { filename: "nota.pdf", contentBase64: "b2k=", purpose: "extract" };

  test("POST /api/v1/beta/files: what it sends and what it answers", async () => {
    const out = await uploadFile(input as any, ctx());
    expect(out).toEqual({ status: "created", fileId: "dfl-1" } as any);
    fits(out, uploadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/beta/files");
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await uploadFile(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, uploadFileContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("llamaparse/start-parse@1", () => {
  const input = { url: "https://example.com/a.pdf", tier: "agentic", pages: "1-3", prompt: "Keep the tables", languages: [ "pt" ], webhookUrl: "https://app.example.com/llama" };

  test("POST /api/v2/parse: what it sends and what it answers", async () => {
    const out = await startParse(input as any, ctx({ connections: { llamaparse: { ...conn, ...{ webhookSecret: "fake-hook-secret" }, apiBase: fake.url } } }));
    expect(out).toEqual({ status: "started", jobId: "pjb-1" } as any);
    fits(out, startParseContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/parse");
    expect(req.body).toEqual({ source_url: "https://example.com/a.pdf", tier: "agentic", version: "latest", page_ranges: { target_pages: "1-3" }, agentic_options: { custom_prompt: "Keep the tables" }, processing_options: { ocr_parameters: { languages: [ "pt" ] } }, webhook_configurations: [ { webhook_url: "https://app.example.com/llama", webhook_events: [ "parse.success", "parse.partial_success", "parse.error", "parse.cancelled" ], webhook_signing_secret: "fake-hook-secret" } ] });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startParse(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startParseContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("llamaparse/get-parse@1", () => {
  const input = { jobId: "pjb-1", text: true };

  test("GET /api/v2/parse/pjb-1: what it sends and what it answers", async () => {
    const out = await getParse(input as any, ctx());
    expect(out).toEqual({ state: "succeeded", markdown: "# Nota\n\n", text: "Nota", pages: [ { number: 1, markdown: "# Nota", error: null }, { number: 2, markdown: "", error: "blank" } ], error: null } as any);
    fits(out, getParseContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/parse/pjb-1");
  });

  test("asks for the pages only once it ended", async () => {
    await getParse(input, ctx());
    expect(fake.requests.map((r) => r.query.getAll("expand"))).toEqual([[], ["markdown", "text"]]);
    fake.reset();
    fake.script({ path: "/api/v2/parse/pjb-1", body: { job: { id: "pjb-1", status: "RUNNING" } } }, { path: "/api/v2/parse/pjb-1", body: { job: { id: "pjb-1", status: "FAILED", error_message: "PDF is protected" } } });
    expect(await getParse(input, ctx())).toEqual({ state: "running", markdown: null, text: null, pages: [], error: null });
    expect(await getParse(input, ctx())).toMatchObject({ state: "failed", error: "PDF is protected" });
    expect(fake.requests).toHaveLength(2);
  });
});

describe("llamaparse/start-extract@1", () => {
  const input = { from: "dfl-1", schema: { type: "object", properties: { total: { type: "number" } } }, tier: "agentic" };

  test("POST /api/v2/extract: what it sends and what it answers", async () => {
    const out = await startExtract(input as any, ctx());
    expect(out).toEqual({ status: "started", jobId: "ext-1" } as any);
    fits(out, startExtractContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/extract");
    expect(req.body).toEqual({ file_input: "dfl-1", configuration: { data_schema: { type: "object", properties: { total: { type: "number" } } }, tier: "agentic" } });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startExtract(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startExtractContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("llamaparse/get-extract@1", () => {
  const input = { jobId: "ext-1" };

  test("GET /api/v2/extract/ext-1: what it sends and what it answers", async () => {
    const out = await getExtract(input as any, ctx());
    expect(out).toEqual({ state: "succeeded", data: { total: 10.5 }, error: null } as any);
    fits(out, getExtractContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/extract/ext-1");
  });

  test("a cancelled one is failed, and says so", async () => {
    fake.script({ path: "/api/v2/extract/ext-1", body: { id: "ext-1", status: "CANCELLED" } });
    expect(await getExtract(input, ctx())).toEqual({ state: "failed", data: null, error: "cancelled" });
  });
});

describe("llamaparse/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { llamaparse: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"sha256=c4560992bcc42aa37bd463c03cc0082b60ca299dc6ee5be4e448d835495c68e1","body":"{\"event_id\":\"ev1\",\"event_type\":\"parse.success\",\"timestamp\":1753985275.1154444,\"data\":{\"id\":\"pjb-1\",\"job_id\":\"pjb-1\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"eventId":"ev1","type":"parse.success","jobId":"pjb-1"} as any);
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
  [uploadFile, { filename: "nota.pdf", contentBase64: "b2k=", purpose: "extract" }, uploadFileContract, "/api/v1/beta/files"],
  [startParse, { url: "https://example.com/a.pdf", tier: "agentic", pages: "1-3", prompt: "Keep the tables", languages: [ "pt" ], webhookUrl: "https://app.example.com/llama" }, startParseContract, "/api/v2/parse"],
  [getParse, { jobId: "pjb-1", text: true }, getParseContract, "/api/v2/parse/pjb-1"],
  [startExtract, { from: "dfl-1", schema: { type: "object", properties: { total: { type: "number" } } }, tier: "agentic" }, startExtractContract, "/api/v2/extract"],
  [getExtract, { jobId: "ext-1" }, getExtractContract, "/api/v2/extract/ext-1"],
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
    const e: any = await run(input, ctx({ connections: { llamaparse: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
