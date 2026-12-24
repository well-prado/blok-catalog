// The sqs nodes against the fake Amazon SQS: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendMessage from "../nodes/v1/sqs/send-message/send-message";
import sendMessageContract from "../nodes/v1/sqs/send-message/send-message.contract.json";
import receiveMessages from "../nodes/v1/sqs/receive-messages/receive-messages";
import receiveMessagesContract from "../nodes/v1/sqs/receive-messages/receive-messages.contract.json";
import deleteMessage from "../nodes/v1/sqs/delete-message/delete-message";
import deleteMessageContract from "../nodes/v1/sqs/delete-message/delete-message.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { region: "us-east-1", accessKeyId: "fake-sqs-accesskeyid", secretAccessKey: "fake-sqs-secretaccesskey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { sqs: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("sqs/send-message@1", () => {
  const input = { queueUrl: "https://sqs.us-east-1.amazonaws.com/1/orders", body: "{}" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "m1" } as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ QueueUrl: "https://sqs.us-east-1.amazonaws.com/1/orders", MessageBody: "{}" });
    expect(req.headers.get("x-amz-target")).toBe("AmazonSQS.SendMessage");
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a FIFO queue: sent again with the same deduplication id", async () => {
    const fifo = { queueUrl: "https://sqs.us-east-1.amazonaws.com/1/orders.fifo", body: "{}", groupId: "g" };
    for (const stepStarts of [1, 2]) expect((await sendMessage(fifo, ctx({ stepStarts }))).status).toBe("sent");
    const [one, two] = fake.requests.map((r) => r.body.MessageDeduplicationId);
    expect(one).toMatch(/^[0-9a-f]{64}$/);
    expect(two).toBe(one);
  });

  test.each([
    ["ThrottlingException", "rate_limited"],
    ["AccessDeniedException", "forbidden"],
    ["UnrecognizedClientException", "unauthorized"],
    ["ResourceNotFoundException", "not_found"],
  ])("HTTP 400 with %s: %s", async (type, code) => {
    fake.script({ path: "/", status: 400, body: { __type: `com.amazonaws#${type}`, message: "no" } });
    expect((await failure(sendMessage(input as any, ctx()), sendMessageContract, conn)).code).toBe(code);
  });
});

describe("sqs/receive-messages@1", () => {
  const input = { queueUrl: "https://sqs.us-east-1.amazonaws.com/1/orders", limit: 1 };

  test("POST /: what it sends and what it answers", async () => {
    const out = await receiveMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { id: "m1", receiptHandle: "h1", body: "{}", receives: 2 } ] } as any);
    fits(out, receiveMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ QueueUrl: "https://sqs.us-east-1.amazonaws.com/1/orders", MaxNumberOfMessages: 1, MessageSystemAttributeNames: [ "ApproximateReceiveCount" ] });
    expect(req.headers.get("x-amz-target")).toBe("AmazonSQS.ReceiveMessage");
  });
});

describe("sqs/delete-message@1", () => {
  const input = { queueUrl: "https://sqs.us-east-1.amazonaws.com/1/orders", receiptHandle: "h1" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await deleteMessage(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ QueueUrl: "https://sqs.us-east-1.amazonaws.com/1/orders", ReceiptHandle: "h1" });
    expect(req.headers.get("x-amz-target")).toBe("AmazonSQS.DeleteMessage");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendMessage, { queueUrl: "https://sqs.us-east-1.amazonaws.com/1/orders", body: "{}" }, sendMessageContract, "/"],
  [receiveMessages, { queueUrl: "https://sqs.us-east-1.amazonaws.com/1/orders", limit: 1 }, receiveMessagesContract, "/"],
  [deleteMessage, { queueUrl: "https://sqs.us-east-1.amazonaws.com/1/orders", receiptHandle: "h1" }, deleteMessageContract, "/"],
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
    const e: any = await run(input, ctx({ connections: { sqs: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
