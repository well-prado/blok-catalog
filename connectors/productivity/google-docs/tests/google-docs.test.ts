// The google-docs nodes against the fake the Google Docs API: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createDocument from "../nodes/v1/google-docs/create-document/create-document";
import createDocumentContract from "../nodes/v1/google-docs/create-document/create-document.contract.json";
import readDocument from "../nodes/v1/google-docs/read-document/read-document";
import readDocumentContract from "../nodes/v1/google-docs/read-document/read-document.contract.json";
import appendText from "../nodes/v1/google-docs/append-text/append-text";
import appendTextContract from "../nodes/v1/google-docs/append-text/append-text.contract.json";
import fillTemplate from "../nodes/v1/google-docs/fill-template/fill-template";
import fillTemplateContract from "../nodes/v1/google-docs/fill-template/fill-template.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-docs-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-docs/create-document@1", () => {
  const input = { title: "Contrato", text: "Olá" };

  test("POST /v1/documents: what it sends and what it answers", async () => {
    const out = await createDocument(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "d1", url: "https://docs.google.com/document/d/d1/edit" } as any);
    fits(out, createDocumentContract.output);
    const req = fake.requests[0]!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/documents");
    expect(req.body).toEqual({ title: "Contrato" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createDocument(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createDocumentContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("the text goes in a second call", async () => {
    await createDocument(input, ctx());
    expect(fake.requests[1]!.path).toBe("/v1/documents/d1:batchUpdate");
    expect(fake.requests[1]!.body).toEqual({ requests: [{ insertText: { text: "Olá", endOfSegmentLocation: {} } }] });
  });
});

describe("google-docs/read-document@1", () => {
  const input = { documentId: "d1" };

  test("GET /v1/documents/d1: what it sends and what it answers", async () => {
    const out = await readDocument(input as any, ctx());
    expect(out).toEqual({ title: "Contrato", text: "Olá, {{nome}}\nA\tB\n", url: "https://docs.google.com/document/d/d1/edit" } as any);
    fits(out, readDocumentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/documents/d1");
  });
});

describe("google-docs/append-text@1", () => {
  const input = { documentId: "d1", text: "\nFim" };

  test("POST /v1/documents/d1:batchUpdate: what it sends and what it answers", async () => {
    const out = await appendText(input as any, ctx());
    expect(out).toEqual({ status: "appended" } as any);
    fits(out, appendTextContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/documents/d1:batchUpdate");
    expect(req.body).toEqual({ requests: [ { insertText: { text: "\nFim", endOfSegmentLocation: {} } } ] });
  });

  test("a step that has started before sends nothing: maybe_appended", async () => {
    const out = await appendText(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_appended");
    fits(out, appendTextContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("google-docs/fill-template@1", () => {
  const input = { documentId: "d1", values: { nome: "Ada", cpf: 1 } };

  test("POST /v1/documents/d1:batchUpdate: what it sends and what it answers", async () => {
    const out = await fillTemplate(input as any, ctx());
    expect(out).toEqual({ replaced: 1, missing: [ "cpf" ] } as any);
    fits(out, fillTemplateContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/documents/d1:batchUpdate");
    expect(req.body).toEqual({ requests: [ { replaceAllText: { containsText: { text: "{{nome}}", matchCase: true }, replaceText: "Ada" } }, { replaceAllText: { containsText: { text: "{{cpf}}", matchCase: true }, replaceText: "1" } } ] });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createDocument, { title: "Contrato", text: "Olá" }, createDocumentContract, "/v1/documents"],
  [readDocument, { documentId: "d1" }, readDocumentContract, "/v1/documents/d1"],
  [appendText, { documentId: "d1", text: "\nFim" }, appendTextContract, "/v1/documents/d1:batchUpdate"],
  [fillTemplate, { documentId: "d1", values: { nome: "Ada", cpf: 1 } }, fillTemplateContract, "/v1/documents/d1:batchUpdate"],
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
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
