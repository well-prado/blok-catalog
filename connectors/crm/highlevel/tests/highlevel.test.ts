// The highlevel nodes against the fake HighLevel: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertContact from "../nodes/v1/highlevel/upsert-contact/upsert-contact";
import upsertContactContract from "../nodes/v1/highlevel/upsert-contact/upsert-contact.contract.json";
import upsertOpportunity from "../nodes/v1/highlevel/upsert-opportunity/upsert-opportunity";
import upsertOpportunityContract from "../nodes/v1/highlevel/upsert-opportunity/upsert-opportunity.contract.json";
import sendMessage from "../nodes/v1/highlevel/send-message/send-message";
import sendMessageContract from "../nodes/v1/highlevel/send-message/send-message.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-highlevel-token", locationId: "fake-highlevel-locationid" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { highlevel: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("highlevel/upsert-contact@1", () => {
  const input = { email: "ada@example.com", firstName: "Ada", customFields: [ { id: "f1", value: "gold" } ] };

  test("POST /contacts/upsert: what it sends and what it answers", async () => {
    const out = await upsertContact(input as any, ctx());
    expect(out).toEqual({ id: "seD4", created: true } as any);
    fits(out, upsertContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts/upsert");
    expect(req.body).toEqual({ email: "ada@example.com", firstName: "Ada", locationId: "fake-highlevel-locationid", customFields: [ { id: "f1", fieldValue: "gold" } ] });
    expect(req.headers.get("version")).toBe("v4");
  });
});

describe("highlevel/upsert-opportunity@1", () => {
  const input = { pipelineId: "p1", contactId: "seD4", name: "Site", status: "open", value: 500 };

  test("POST /opportunities/upsert: what it sends and what it answers", async () => {
    const out = await upsertOpportunity(input as any, ctx());
    expect(out).toEqual({ id: "yWQo", created: false } as any);
    fits(out, upsertOpportunityContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/opportunities/upsert");
    expect(req.body).toEqual({ locationId: "fake-highlevel-locationid", pipelineId: "p1", contactId: "seD4", name: "Site", status: "open", monetaryValue: 500 });
  });
});

describe("highlevel/send-message@1", () => {
  const input = { contactId: "seD4", channel: "WhatsApp", text: "Oi" };

  test("POST /conversations/messages: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "t22c", conversationId: "ABC1" } as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/conversations/messages");
    expect(req.body).toEqual({ type: "WhatsApp", contactId: "seD4", message: "Oi" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertContact, { email: "ada@example.com", firstName: "Ada", customFields: [ { id: "f1", value: "gold" } ] }, upsertContactContract, "/contacts/upsert"],
  [upsertOpportunity, { pipelineId: "p1", contactId: "seD4", name: "Site", status: "open", value: 500 }, upsertOpportunityContract, "/opportunities/upsert"],
  [sendMessage, { contactId: "seD4", channel: "WhatsApp", text: "Oi" }, sendMessageContract, "/conversations/messages"],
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
    const e: any = await run(input, ctx({ connections: { highlevel: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
