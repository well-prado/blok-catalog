// The onfleet nodes against the fake Onfleet: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createTask from "../nodes/v1/onfleet/create-task/create-task";
import createTaskContract from "../nodes/v1/onfleet/create-task/create-task.contract.json";
import getTask from "../nodes/v1/onfleet/get-task/get-task";
import getTaskContract from "../nodes/v1/onfleet/get-task/get-task.contract.json";
import deleteTask from "../nodes/v1/onfleet/delete-task/delete-task";
import deleteTaskContract from "../nodes/v1/onfleet/delete-task/delete-task.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-onfleet-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { onfleet: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("onfleet/create-task@1", () => {
  const input = { address: "543 Howard St, San Francisco, CA", recipientName: "Ada", recipientPhone: "+14155550100" };

  test("POST /tasks: what it sends and what it answers", async () => {
    const out = await createTask(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "t1", shortId: "ab12", state: "unassigned", trackingUrl: "https://onf.lt/ab12", workerId: null, succeeded: null } as any);
    fits(out, createTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/tasks");
    expect(req.body).toEqual({ destination: { address: { unparsed: "543 Howard St, San Francisco, CA" } }, recipients: [ { name: "Ada", phone: "+14155550100" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createTask(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createTaskContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("onfleet/get-task@1", () => {
  const input = { id: "t2" };

  test("GET /tasks/t2: what it sends and what it answers", async () => {
    const out = await getTask(input as any, ctx());
    expect(out).toEqual({ id: "t2", shortId: "cd34", state: "completed", trackingUrl: "https://onf.lt/cd34", workerId: "w1", succeeded: true } as any);
    fits(out, getTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/tasks/t2");
  });
});

describe("onfleet/delete-task@1", () => {
  const input = { id: "t1" };

  test("DELETE /tasks/t1: what it sends and what it answers", async () => {
    const out = await deleteTask(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/tasks/t1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createTask, { address: "543 Howard St, San Francisco, CA", recipientName: "Ada", recipientPhone: "+14155550100" }, createTaskContract, "/tasks"],
  [getTask, { id: "t2" }, getTaskContract, "/tasks/t2"],
  [deleteTask, { id: "t1" }, deleteTaskContract, "/tasks/t1"],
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
    const e: any = await run(input, ctx({ connections: { onfleet: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
