// The convertapi nodes against the fake ConvertAPI: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import convertFile from "../nodes/v1/convertapi/convert-file/convert-file";
import convertFileContract from "../nodes/v1/convertapi/convert-file/convert-file.contract.json";
import startConversion from "../nodes/v1/convertapi/start-conversion/start-conversion";
import startConversionContract from "../nodes/v1/convertapi/start-conversion/start-conversion.contract.json";
import getConversion from "../nodes/v1/convertapi/get-conversion/get-conversion";
import getConversionContract from "../nodes/v1/convertapi/get-conversion/get-conversion.contract.json";
import getAccount from "../nodes/v1/convertapi/get-account/get-account";
import getAccountContract from "../nodes/v1/convertapi/get-account/get-account.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiToken: "fake-convertapi-apitoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { convertapi: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("convertapi/convert-file@1", () => {
  const input = { from: "docx", to: "pdf", url: "https://example.com/a.docx", options: { PageRange: "1-3" } };

  test("POST /convert/docx/to/pdf: what it sends and what it answers", async () => {
    const out = await convertFile(input as any, ctx());
    expect(out).toEqual({ files: [ { filename: "a.pdf", size: 2, url: "https://v2.convertapi.com/d/f1/a.pdf", contentBase64: null } ], cost: 1 } as any);
    fits(out, convertFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/convert/docx/to/pdf");
  });

  test("a file at fault is invalid_input, a used up plan quota_exceeded, though the statuses say 500 and 403", async () => {
    for (const [status, Code, code] of [[500, 5003, "invalid_input"], [415, 4150, "invalid_input"], [403, 4030, "quota_exceeded"], [500, 5001, "provider_rejected"], [500, 50050, "upstream_unavailable"]] as const) {
      fake.script({ path: "/convert/docx/to/pdf", status, body: { Code, Message: "the reason" } });
      expect((await failure(convertFile(input as any, ctx()), convertFileContract, conn)).code).toBe(code);
    }
  });

  test("what the form carries: a file's content, a page's address, inline or stored", async () => {
    const sent: Record<string, unknown>[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (_: unknown, init: any) => {
      sent.push(Object.fromEntries(init.body));
      return Response.json({ ConversionCost: 1, Files: [{ FileName: "a.pdf", FileSize: 2, FileData: "b2k=" }] });
    }) as any;
    try {
      const out = await convertFile({ from: "docx", to: "pdf", filename: "a.docx", contentBase64: "b2k=", inline: true }, ctx());
      expect(out.files).toEqual([{ filename: "a.pdf", size: 2, url: null, contentBase64: "b2k=" }]);
      await convertFile({ from: "web", to: "pdf", url: "https://example.com", options: { ViewportWidth: 800 } }, ctx());
    } finally {
      globalThis.fetch = real;
    }
    expect((sent[0]!.File as File).name).toBe("a.docx");
    expect(await (sent[0]!.File as File).text()).toBe("oi");
    expect(sent[0]!.StoreFile).toBeUndefined();
    expect(sent[1]).toEqual({ ViewportWidth: "800", Url: "https://example.com", StoreFile: "true" });
  });
});

describe("convertapi/start-conversion@1", () => {
  const input = { from: "docx", to: "pdf", url: "https://example.com/a.docx", webhookUrl: "https://app.example.com/convertapi?key=s3" };

  test("POST /async/convert/docx/to/pdf: what it sends and what it answers", async () => {
    const out = await startConversion(input as any, ctx());
    expect(out).toEqual({ status: "started", jobId: "86dbfae4c92cd3869c30e7e9d1625918" } as any);
    fits(out, startConversionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/async/convert/docx/to/pdf");
    expect(Object.fromEntries(req.query)).toEqual({ JobId: "86dbfae4c92cd3869c30e7e9d1625918", WebHook: "https://app.example.com/convertapi?key=s3" });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startConversion(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startConversionContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("convertapi/get-conversion@1", () => {
  const input = { jobId: "j1" };

  test("GET /async/job/j1: what it sends and what it answers", async () => {
    const out = await getConversion(input as any, ctx());
    expect(out).toEqual({ state: "succeeded", files: [ { filename: "a.pdf", size: 2, url: "https://v2.convertapi.com/d/f1/a.pdf", contentBase64: null } ], error: null } as any);
    fits(out, getConversionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/async/job/j1");
  });

  test("one still running, one that failed, and one that is not there", async () => {
    fake.script({ path: "/async/job/j1", status: 202, body: "" }, { path: "/async/job/j1", status: 500, body: { Code: 5003, Message: "File is password protected." } }, { path: "/async/job/j1", status: 404, body: "" });
    expect(await getConversion(input, ctx())).toEqual({ state: "running", files: [], error: null });
    expect(await getConversion(input, ctx())).toEqual({ state: "failed", files: [], error: "File is password protected." });
    expect((await failure(getConversion(input, ctx()), getConversionContract, conn)).code).toBe("not_found");
    fake.script({ path: "/async/job/j1", status: 400, body: "" });
    expect((await failure(getConversion(input, ctx()), getConversionContract, conn)).code).toBe("invalid_input");
  });

  test("a wrong token is only refused here: the start takes any", async () => {
    fake.script({ path: "/async/job/j1", status: 401, body: { Code: 4011, Message: "Unauthorized." } });
    expect((await failure(getConversion(input, ctx()), getConversionContract, conn)).code).toBe("unauthorized");
  });
});

describe("convertapi/get-account@1", () => {
  const input = {};

  test("GET /user: what it sends and what it answers", async () => {
    const out = await getAccount(input as any, ctx());
    expect(out).toEqual({ active: true, total: 5000, used: 1642 } as any);
    fits(out, getAccountContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/user");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [convertFile, { from: "docx", to: "pdf", url: "https://example.com/a.docx", options: { PageRange: "1-3" } }, convertFileContract, "/convert/docx/to/pdf"],
  [startConversion, { from: "docx", to: "pdf", url: "https://example.com/a.docx", webhookUrl: "https://app.example.com/convertapi?key=s3" }, startConversionContract, "/async/convert/docx/to/pdf"],
  [getAccount, {}, getAccountContract, "/user"],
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
    const e: any = await run(input, ctx({ connections: { convertapi: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
