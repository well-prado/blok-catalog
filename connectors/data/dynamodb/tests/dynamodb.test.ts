// The dynamodb nodes against the fake Amazon DynamoDB: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import putItem from "../nodes/v1/dynamodb/put-item/put-item";
import putItemContract from "../nodes/v1/dynamodb/put-item/put-item.contract.json";
import getItem from "../nodes/v1/dynamodb/get-item/get-item";
import getItemContract from "../nodes/v1/dynamodb/get-item/get-item.contract.json";
import query from "../nodes/v1/dynamodb/query/query";
import queryContract from "../nodes/v1/dynamodb/query/query.contract.json";
import deleteItem from "../nodes/v1/dynamodb/delete-item/delete-item";
import deleteItemContract from "../nodes/v1/dynamodb/delete-item/delete-item.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { region: "us-east-1", accessKeyId: "fake-dynamodb-accesskeyid", secretAccessKey: "fake-dynamodb-secretaccesskey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { dynamodb: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("dynamodb/put-item@1", () => {
  const input = { table: "orders", item: { pk: "a", total: 12.5, tags: [ "x" ], paid: true, note: null } };

  test("POST /: what it sends and what it answers", async () => {
    const out = await putItem(input as any, ctx());
    expect(out).toEqual({ written: true } as any);
    fits(out, putItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ TableName: "orders", Item: { pk: { S: "a" }, total: { N: "12.5" }, tags: { L: [ { S: "x" } ] }, paid: { BOOL: true }, note: { NULL: true } } });
    expect(req.headers.get("x-amz-target")).toBe("DynamoDB_20120810.PutItem");
  });

  test("onlyIfAbsent, and the item is there: conflict", async () => {
    fake.script({ path: "/", status: 400, body: { __type: "com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException", message: "The conditional request failed" } });
    expect((await failure(putItem({ ...input, onlyIfAbsent: "pk" }, ctx()), putItemContract, conn)).code).toBe("conflict");
    expect(fake.requests[0]!.body).toMatchObject({ ConditionExpression: "attribute_not_exists(#k)", ExpressionAttributeNames: { "#k": "pk" } });
  });

  test.each([
    ["ThrottlingException", "rate_limited"],
    ["AccessDeniedException", "forbidden"],
    ["UnrecognizedClientException", "unauthorized"],
    ["ResourceNotFoundException", "not_found"],
  ])("HTTP 400 with %s: %s", async (type, code) => {
    fake.script({ path: "/", status: 400, body: { __type: `com.amazonaws#${type}`, message: "no" } });
    expect((await failure(putItem(input as any, ctx()), putItemContract, conn)).code).toBe(code);
  });
});

describe("dynamodb/get-item@1", () => {
  const input = { table: "orders", key: { pk: "a" } };

  test("POST /: what it sends and what it answers", async () => {
    const out = await getItem(input as any, ctx());
    expect(out).toEqual({ item: { pk: "a", n: 1.5, tags: [ "x", null ], m: { ok: true }, set: [ "p" ] } } as any);
    fits(out, getItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ TableName: "orders", Key: { pk: { S: "a" } } });
    expect(req.headers.get("x-amz-target")).toBe("DynamoDB_20120810.GetItem");
  });
});

describe("dynamodb/query@1", () => {
  const input = { table: "orders", key: { pk: "a" }, sort: { name: "sk", op: "begins_with", value: "2026" }, limit: 1 };

  test("POST /: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ items: [ { pk: "a", sk: "1" } ], cursor: "eyJwayI6eyJTIjoiYSJ9LCJzayI6eyJTIjoiMSJ9fQ" } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ TableName: "orders", KeyConditionExpression: "#p = :p AND begins_with(#s, :s)", ExpressionAttributeNames: { "#p": "pk", "#s": "sk" }, ExpressionAttributeValues: { ":p": { S: "a" }, ":s": { S: "2026" } }, ScanIndexForward: true, Limit: 1 });
    expect(req.headers.get("x-amz-target")).toBe("DynamoDB_20120810.Query");
  });

  test("the cursor goes back as the start key; another text is refused", async () => {
    await query({ ...input, cursor: "eyJwayI6eyJTIjoiYSJ9LCJzayI6eyJTIjoiMSJ9fQ" } as any, ctx());
    expect(fake.requests[0]!.body.ExclusiveStartKey).toEqual({ pk: { S: "a" }, sk: { S: "1" } });
    expect((await failure(query({ ...input, cursor: "nope" } as any, ctx()), queryContract, conn)).code).toBe("invalid_input");
  });
});

describe("dynamodb/delete-item@1", () => {
  const input = { table: "orders", key: { pk: "a" } };

  test("POST /: what it sends and what it answers", async () => {
    const out = await deleteItem(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ TableName: "orders", Key: { pk: { S: "a" } } });
    expect(req.headers.get("x-amz-target")).toBe("DynamoDB_20120810.DeleteItem");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [putItem, { table: "orders", item: { pk: "a", total: 12.5, tags: [ "x" ], paid: true, note: null } }, putItemContract, "/"],
  [getItem, { table: "orders", key: { pk: "a" } }, getItemContract, "/"],
  [query, { table: "orders", key: { pk: "a" }, sort: { name: "sk", op: "begins_with", value: "2026" }, limit: 1 }, queryContract, "/"],
  [deleteItem, { table: "orders", key: { pk: "a" } }, deleteItemContract, "/"],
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
    const e: any = await run(input, ctx({ connections: { dynamodb: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
