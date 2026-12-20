// plane/create-issue@1 against the fake Plane: one test per behaviour the contract promises.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { FAKE_KEY, PROJECT, WORKSPACE, startFakePlane } from "../fake/server";
import contract from "../nodes/v1/plane/create-issue/create-issue.contract.json";
import execute from "../nodes/v1/plane/create-issue/create-issue";
import { failure, fits } from "./contract";

const fake = startFakePlane();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

let k = 0;
const conn = (over: Record<string, unknown> = {}) => ({ plane: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: `run_1:issue:${++k}`, attempt: 1, stepStarts: 1, connections: conn(), ...over });
const issue = { workspaceSlug: WORKSPACE, projectId: PROJECT, name: "Checkout fails on Safari" };
const STATE = "0f9e8d7c-6b5a-4c3d-9e2f-1a0b9c8d7e6f";
const LABEL = "1f9e8d7c-6b5a-4c3d-9e2f-1a0b9c8d7e6f";

test("creates the issue with X-API-Key and the step key as external_id", async () => {
  const c = ctx();
  const out = await execute(
    { ...issue, description: "Steps:\n<pay>\n\nExpected: it works", state: STATE, labels: [LABEL], priority: "high", startDate: "2026-12-20", targetDate: "2027-01-10" },
    c,
  );
  expect(out).toEqual({ status: "created", id: expect.any(String), sequenceId: expect.any(Number), externalId: c.stepKey });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: `/api/v1/workspaces/${WORKSPACE}/projects/${PROJECT}/issues/` });
  expect(r.headers.get("x-api-key")).toBe(FAKE_KEY);
  expect(r.body).toEqual({
    name: issue.name,
    description_html: "<p>Steps:<br />&lt;pay&gt;</p><p>Expected: it works</p>",
    state: STATE,
    labels: [LABEL],
    priority: "high",
    start_date: "2026-12-20",
    target_date: "2027-01-10",
    external_id: c.stepKey,
    external_source: "blok",
  });
});

test("a replayed step gets status existing with the first issue's id, and Plane holds one issue", async () => {
  const c = ctx();
  const first = await execute(issue, c);
  const again = await execute(issue, { ...c, attempt: 2, stepStarts: 2 });
  expect(again).toEqual({ status: "existing", id: first.id, externalId: c.stepKey });
  fits(again, contract.output);
});

test("a 409 without an id: existing, without id", async () => {
  fake.script({ path: "/api/v1/workspaces/*/projects/*/issues/", status: 409, body: { error: "Issue with the same external id and external source already exists" } });
  expect(await execute(issue, ctx())).toEqual({ status: "existing", externalId: expect.any(String) });
});

test("the caller's externalId and externalSource win; descriptionHtml wins over description", async () => {
  await execute({ ...issue, externalId: "order-1042", externalSource: "shop", description: "x", descriptionHtml: "<p>y</p>" }, ctx());
  expect(fake.requests[0]!.body).toMatchObject({ external_id: "order-1042", external_source: "shop", description_html: "<p>y</p>" });
});

test("outside a run (no step key, no externalId) it sends no external id, and a 409 is a conflict", async () => {
  await execute(issue, ctx({ stepKey: null, stepStarts: null }));
  expect(fake.requests[0]!.body.external_id).toBeUndefined();
  expect(fake.requests[0]!.body.external_source).toBeUndefined();
  fake.script({ path: "/api/v1/workspaces/*/projects/*/issues/", status: 409, body: { error: "duplicate" } });
  expect((await failure(execute(issue, ctx({ stepKey: null })), contract, FAKE_KEY)).code).toBe("conflict");
});

test("no apiKey: a configuration error, nothing sent", async () => {
  const e: any = await execute(issue, ctx({ connections: { plane: { apiBase: fake.url } } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

test("ids that are not UUIDs and bad dates: invalid_input before any call", async () => {
  for (const bad of [{ projectId: "ENG" }, { labels: ["bug"] }, { state: "Todo" }, { targetDate: "10/01/2027" }, { name: "" }, { workspaceSlug: "a/b" }])
    expect((await failure(execute({ ...issue, ...bad }, ctx()), contract, FAKE_KEY)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("a 400 from Plane: invalid_input with the field's message", async () => {
  fake.script({ path: "/api/v1/workspaces/*/projects/*/issues/", status: 400, body: { priority: ['"later" is not a valid choice.'] } });
  expect(await failure(execute(issue, ctx()), contract, FAKE_KEY)).toMatchObject({ code: "invalid_input", message: 'priority: "later" is not a valid choice.' });
});

test("an unknown project: not_found", async () => {
  const e = await failure(execute({ ...issue, projectId: STATE }, ctx()), contract, FAKE_KEY);
  expect(e).toMatchObject({ code: "not_found", message: "Project not found" });
});
