// The clickup nodes against the fake ClickUp: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/space";
import getTask from "../nodes/v1/clickup/get-task/get-task";
import getTaskContract from "../nodes/v1/clickup/get-task/get-task.contract.json";
import deleteTask from "../nodes/v1/clickup/delete-task/delete-task";
import deleteTaskContract from "../nodes/v1/clickup/delete-task/delete-task.contract.json";
import setCustomField from "../nodes/v1/clickup/set-custom-field/set-custom-field";
import setCustomFieldContract from "../nodes/v1/clickup/set-custom-field/set-custom-field.contract.json";
import tagTask from "../nodes/v1/clickup/tag-task/tag-task";
import tagTaskContract from "../nodes/v1/clickup/tag-task/tag-task.contract.json";
import listSpaces from "../nodes/v1/clickup/list-spaces/list-spaces";
import listSpacesContract from "../nodes/v1/clickup/list-spaces/list-spaces.contract.json";
import listLists from "../nodes/v1/clickup/list-lists/list-lists";
import listListsContract from "../nodes/v1/clickup/list-lists/list-lists.contract.json";
import verifyWebhook from "../nodes/v1/clickup/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/clickup/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-clickup-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { clickup: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("clickup/get-task@1", () => {
  const input = { taskId: "8x" };

  test("GET /task/8x: what it sends and what it answers", async () => {
    const out = await getTask(input as any, ctx());
    expect(out).toEqual({ id: "8x", name: "Ship", description: "Do it", taskStatus: "open", priority: "high", assignees: [ "ada@example.com" ], tags: [ "web" ], dueDate: null, listId: "l1", parentId: null, url: "https://app.clickup.com/t/8x", updatedAt: "1700000000000", customFields: [ { id: "f1", name: "Cost", type: "currency", value: "10" } ] } as any);
    fits(out, getTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/task/8x");
  });
});

describe("clickup/delete-task@1", () => {
  const input = { taskId: "8x" };

  test("DELETE /task/8x: what it sends and what it answers", async () => {
    const out = await deleteTask(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/task/8x");
  });

  test("already gone: no error", async () => {
    expect(await deleteTask({ taskId: "9" }, ctx())).toEqual({ deleted: false });
  });
});

describe("clickup/set-custom-field@1", () => {
  const input = { taskId: "8x", fieldId: "f1", value: 10 };

  test("POST /task/8x/field/f1: what it sends and what it answers", async () => {
    const out = await setCustomField(input as any, ctx());
    expect(out).toEqual({ status: "set" } as any);
    fits(out, setCustomFieldContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/task/8x/field/f1");
    expect(req.body).toEqual({ value: 10 });
  });

  test("no value: emptied", async () => {
    expect(await setCustomField({ taskId: "8x", fieldId: "f1" }, ctx())).toEqual({ status: "cleared" });
    expect(fake.requests[0]!.method).toBe("DELETE");
  });
});

describe("clickup/tag-task@1", () => {
  const input = { taskId: "8x", tag: "web app" };

  test("POST /task/8x/tag/web%20app: what it sends and what it answers", async () => {
    const out = await tagTask(input as any, ctx());
    expect(out).toEqual({ status: "tagged" } as any);
    fits(out, tagTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/task/8x/tag/web%20app");
  });
});

describe("clickup/list-spaces@1", () => {
  const input = {};

  test("GET /team/t1/space: what it sends and what it answers", async () => {
    const out = await listSpaces(input as any, ctx());
    expect(out).toEqual({ workspaces: [ { id: "t1", name: "Blok", spaces: [ { id: "s1", name: "Web" } ] } ] } as any);
    fits(out, listSpacesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/team/t1/space");
    expect(Object.fromEntries(req.query)).toEqual({ archived: "false" });
  });
});

describe("clickup/list-lists@1", () => {
  const input = { spaceId: "s1" };

  test("GET /space/s1/folder: what it sends and what it answers", async () => {
    const out = await listLists(input as any, ctx());
    expect(out).toEqual({ lists: [ { id: "l1", name: "Todo", folder: null }, { id: "l2", name: "Launch", folder: "Q1" } ] } as any);
    fits(out, listListsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/space/s1/folder");
    expect(Object.fromEntries(req.query)).toEqual({ archived: "false" });
  });
});

describe("clickup/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { clickup: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"50dbd7c49c1f4ade5272f10a7c39ecec8f22b1b6af324a98c4dbd6b2521b55c5","body":"{\"event\":\"taskStatusUpdated\",\"task_id\":\"8x\",\"webhook_id\":\"w\"}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"taskStatusUpdated","taskId":"8x","event":{"event":"taskStatusUpdated","task_id":"8x","webhook_id":"w"}} as any);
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
  [getTask, { taskId: "8x" }, getTaskContract, "/task/8x"],
  [deleteTask, { taskId: "8x" }, deleteTaskContract, "/task/8x"],
  [setCustomField, { taskId: "8x", fieldId: "f1", value: 10 }, setCustomFieldContract, "/task/8x/field/f1"],
  [tagTask, { taskId: "8x", tag: "web app" }, tagTaskContract, "/task/8x/tag/web%20app"],
  [listSpaces, {}, listSpacesContract, "/team"],
  [listLists, { spaceId: "s1" }, listListsContract, "/space/s1/folder"],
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
    if (status === 404 && ["clickup/delete-task@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { clickup: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
