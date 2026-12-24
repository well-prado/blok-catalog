// The bubble nodes against the fake Bubble: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import findThings from "../nodes/v1/bubble/find-things/find-things";
import findThingsContract from "../nodes/v1/bubble/find-things/find-things.contract.json";
import createThing from "../nodes/v1/bubble/create-thing/create-thing";
import createThingContract from "../nodes/v1/bubble/create-thing/create-thing.contract.json";
import updateThing from "../nodes/v1/bubble/update-thing/update-thing";
import updateThingContract from "../nodes/v1/bubble/update-thing/update-thing.contract.json";
import runWorkflow from "../nodes/v1/bubble/run-workflow/run-workflow";
import runWorkflowContract from "../nodes/v1/bubble/run-workflow/run-workflow.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiToken: "fake-bubble-apitoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { bubble: { ...conn, url: fake.url } },
  ...over,
});

describe("bubble/find-things@1", () => {
  const input = { type: "Rental Unit", constraints: [ { field: "name", condition: "equals", value: "A" } ] };

  test("GET /obj/rentalunit: what it sends and what it answers", async () => {
    const out = await findThings(input as any, ctx());
    expect(out).toEqual({ things: [ { _id: "1x2", name: "A" } ], remaining: 0 } as any);
    fits(out, findThingsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/obj/rentalunit");
    expect(Object.fromEntries(req.query)).toEqual({ constraints: "[{\"key\":\"name\",\"constraint_type\":\"equals\",\"value\":\"A\"}]", limit: "100" });
  });
});

describe("bubble/create-thing@1", () => {
  const input = { type: "user note", fields: { text: "Hi" } };

  test("POST /obj/usernote: what it sends and what it answers", async () => {
    const out = await createThing(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "1x3" } as any);
    fits(out, createThingContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/obj/usernote");
    expect(req.body).toEqual({ text: "Hi" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createThing(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createThingContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("bubble/update-thing@1", () => {
  const input = { type: "note", id: "1x3", fields: { text: "Bye" } };

  test("PATCH /obj/note/1x3: what it sends and what it answers", async () => {
    const out = await updateThing(input as any, ctx());
    expect(out).toEqual({ updated: true } as any);
    fits(out, updateThingContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/obj/note/1x3");
    expect(req.body).toEqual({ text: "Bye" });
  });
});

describe("bubble/run-workflow@1", () => {
  const input = { workflow: "notify", parameters: { user: "1x2" } };

  test("POST /wf/notify: what it sends and what it answers", async () => {
    const out = await runWorkflow(input as any, ctx());
    expect(out).toEqual({ status: "done", response: { sent: true } } as any);
    fits(out, runWorkflowContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/wf/notify");
    expect(req.body).toEqual({ user: "1x2" });
  });

  test("a step that has started before sends nothing: maybe_done", async () => {
    const out = await runWorkflow(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_done");
    fits(out, runWorkflowContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [findThings, { type: "Rental Unit", constraints: [ { field: "name", condition: "equals", value: "A" } ] }, findThingsContract, "/obj/rentalunit"],
  [createThing, { type: "user note", fields: { text: "Hi" } }, createThingContract, "/obj/usernote"],
  [updateThing, { type: "note", id: "1x3", fields: { text: "Bye" } }, updateThingContract, "/obj/note/1x3"],
  [runWorkflow, { workflow: "notify", parameters: { user: "1x2" } }, runWorkflowContract, "/wf/notify"],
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
    const e: any = await run(input, ctx({ connections: { bubble: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
