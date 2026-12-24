// The textract nodes against the fake Amazon Textract: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import readText from "../nodes/v1/textract/read-text/read-text";
import readTextContract from "../nodes/v1/textract/read-text/read-text.contract.json";
import readInvoice from "../nodes/v1/textract/read-invoice/read-invoice";
import readInvoiceContract from "../nodes/v1/textract/read-invoice/read-invoice.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { region: "us-east-1", accessKeyId: "fake-textract-accesskeyid", secretAccessKey: "fake-textract-secretaccesskey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { textract: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("textract/read-text@1", () => {
  const input = { contentBase64: "b2k=" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await readText(input as any, ctx());
    expect(out).toEqual({ text: "Total 12.50\nThanks", lines: [ { text: "Total 12.50", confidence: 99.5 }, { text: "Thanks", confidence: 98.5 } ] } as any);
    fits(out, readTextContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ Document: { Bytes: "b2k=" } });
    expect(req.headers.get("x-amz-target")).toBe("Textract.DetectDocumentText");
  });

  test.each([
    ["ThrottlingException", "rate_limited"],
    ["AccessDeniedException", "forbidden"],
    ["UnrecognizedClientException", "unauthorized"],
    ["ResourceNotFoundException", "not_found"],
  ])("HTTP 400 with %s: %s", async (type, code) => {
    fake.script({ path: "/", status: 400, body: { __type: `com.amazonaws#${type}`, message: "no" } });
    expect((await failure(readText(input as any, ctx()), readTextContract, conn)).code).toBe(code);
  });
});

describe("textract/read-invoice@1", () => {
  const input = { s3: { bucket: "in", key: "a.png" } };

  test("POST /: what it sends and what it answers", async () => {
    const out = await readInvoice(input as any, ctx());
    expect(out).toEqual({ fields: [ { type: "TOTAL", label: "Total", value: "12.50", confidence: 98.5 } ], items: [ { ITEM: "Coffee", PRICE: "12.50" } ] } as any);
    fits(out, readInvoiceContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ Document: { S3Object: { Bucket: "in", Name: "a.png" } } });
    expect(req.headers.get("x-amz-target")).toBe("Textract.AnalyzeExpense");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [readText, { contentBase64: "b2k=" }, readTextContract, "/"],
  [readInvoice, { s3: { bucket: "in", key: "a.png" } }, readInvoiceContract, "/"],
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
    const e: any = await run(input, ctx({ connections: { textract: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
