// The typeform nodes against the fake Typeform: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listForms from "../nodes/v1/typeform/list-forms/list-forms";
import listFormsContract from "../nodes/v1/typeform/list-forms/list-forms.contract.json";
import listResponses from "../nodes/v1/typeform/list-responses/list-responses";
import listResponsesContract from "../nodes/v1/typeform/list-responses/list-responses.contract.json";
import listNewResponses from "../nodes/v1/typeform/list-new-responses/list-new-responses";
import listNewResponsesContract from "../nodes/v1/typeform/list-new-responses/list-new-responses.contract.json";
import verifyWebhook from "../nodes/v1/typeform/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/typeform/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-typeform-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { typeform: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("typeform/list-forms@1", () => {
  const input = {};

  test("GET /forms: what it sends and what it answers", async () => {
    const out = await listForms(input as any, ctx());
    expect(out).toEqual({ forms: [ { formId: "F1", title: "Leads", updatedAt: "2026-12-01T00:00:00Z", url: "https://form.typeform.com/to/F1" } ], total: 1, pages: 1 } as any);
    fits(out, listFormsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/forms");
    expect(Object.fromEntries(req.query)).toEqual({ page: "1", page_size: "50" });
  });
});

describe("typeform/list-responses@1", () => {
  const input = { formId: "F1", limit: 1 };

  test("GET /forms/F1/responses: what it sends and what it answers", async () => {
    const out = await listResponses(input as any, ctx());
    expect(out).toEqual({ responses: [ { responseId: "r1", submittedAt: "2026-12-01T10:00:00Z", answers: [ { fieldId: "f1", ref: "email", type: "email", value: "ana@example.com" }, { fieldId: "f2", ref: "pick", type: "choices", value: [ "A", "B" ] } ], hidden: { from: "ads" }, score: 2 } ], total: 9, before: "r1" } as any);
    fits(out, listResponsesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/forms/F1/responses");
    expect(Object.fromEntries(req.query)).toEqual({ page_size: "1" });
  });
});

describe("typeform/list-new-responses@1", () => {
  const input = { formId: "F1", cursor: "2026-12-01T09:00:00Z|r0" };

  test("GET /forms/F1/responses: what it sends and what it answers", async () => {
    const out = await listNewResponses(input as any, ctx());
    expect(out).toEqual({ responses: [ { responseId: "r1", submittedAt: "2026-12-01T10:00:00Z", answers: [ { fieldId: "f1", ref: "email", type: "email", value: "ana@example.com" }, { fieldId: "f2", ref: "pick", type: "choices", value: [ "A", "B" ] } ], hidden: { from: "ads" }, score: 2 } ], cursor: "2026-12-01T10:00:00Z|r1", more: false } as any);
    fits(out, listNewResponsesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/forms/F1/responses");
    expect(Object.fromEntries(req.query)).toEqual({ page_size: "1000", since: "2026-12-01T09:00:00Z", sort: "submitted_at,asc" });
  });

  test("the first run: where to start; then nothing twice", async () => {
    const first = await listNewResponses({ formId: "F1" }, ctx());
    expect(first).toEqual({ responses: [], cursor: "2026-12-01T10:00:00Z|r1", more: false });
    expect(await listNewResponses({ formId: "F1", cursor: first.cursor }, ctx())).toEqual(first);
  });

  test("a form nobody answered: from now on", async () => {
    fake.script({ path: "/forms/F1/responses", status: 200, body: { items: [], total_items: 0, page_count: 0 } });
    expect((await listNewResponses({ formId: "F1" }, ctx({ now: 1770000000000 }))).cursor).toBe("2026-02-02T02:40:00Z|");
  });
});

describe("typeform/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { typeform: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"sha256=D+3fEyq5c8+MaK8wEctEG8ABxL9NHg3j3YtqgUVZs+k=","body":"{\"event_id\":\"e1\",\"event_type\":\"form_response\",\"form_response\":{\"form_id\":\"F1\",\"token\":\"r1\",\"submitted_at\":\"2026-12-01T10:00:00Z\",\"hidden\":{\"from\":\"ads\"},\"calculated\":{\"score\":2},\"answers\":[{\"type\":\"email\",\"email\":\"ana@example.com\",\"field\":{\"id\":\"f1\",\"ref\":\"email\",\"type\":\"email\"}}]}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"eventId":"e1","formId":"F1","response":{"responseId":"r1","submittedAt":"2026-12-01T10:00:00Z","answers":[{"fieldId":"f1","ref":"email","type":"email","value":"ana@example.com"}],"hidden":{"from":"ads"},"score":2}} as any);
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
  [listForms, {}, listFormsContract, "/forms"],
  [listResponses, { formId: "F1", limit: 1 }, listResponsesContract, "/forms/F1/responses"],
  [listNewResponses, { formId: "F1", cursor: "2026-12-01T09:00:00Z|r0" }, listNewResponsesContract, "/forms/F1/responses"],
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
    const e: any = await run(input, ctx({ connections: { typeform: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
