// notion/create-page@1 against the fake Notion API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { CREATED, FAKE_DB, FAKE_TOKEN, startFakeNotion } from "../fake/server";
import contract from "../nodes/v1/notion/create-page/create-page.contract.json";
import execute from "../nodes/v1/notion/create-page/create-page";
import { failure, fits } from "./contract";

const fake = startFakeNotion();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  stepKey: "run_1:create",
  attempt: 1,
  stepStarts: 1,
  connections: { notion: { token: FAKE_TOKEN, apiBase: fake.url } },
  ...over,
});
const name = { Name: { title: [{ text: { content: "Ada" } }] } };
const paragraph = { object: "block", type: "paragraph", paragraph: { rich_text: [{ text: { content: "hi" } }] } };

test("creates the page once, with the documented headers, and answers its id and url", async () => {
  const out = await execute({ databaseId: FAKE_DB, properties: name, children: [paragraph] }, ctx());
  fits(out, contract.output);
  expect(out).toMatchObject({ status: "created", createdTime: CREATED });
  expect(out.url).toBe(`https://www.notion.so/${out.id!.replaceAll("-", "")}`);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({
    method: "POST",
    path: "/v1/pages",
    body: { parent: { database_id: FAKE_DB }, properties: name, children: [paragraph] },
  });
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  expect(req.headers.get("notion-version")).toBe("2022-06-28");
  expect(fake.pages.get(out.id!)?.properties).toEqual(name);
});

test("a step that started before creates nothing and answers maybe_created", async () => {
  const out = await execute({ databaseId: FAKE_DB, properties: name }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_created" });
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it creates", async () => {
  expect(await execute({ databaseId: FAKE_DB, properties: name }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({
    status: "created",
  });
});

test("a database the integration cannot see: notion_not_found", async () => {
  const e = await failure(execute({ databaseId: "0000", properties: name }, ctx()), contract, FAKE_TOKEN);
  expect(e.code).toBe("notion_not_found");
  expect(e.message).toContain("Could not find database");
});

test("an unknown property: notion_refused, in Notion's words", async () => {
  const e = await failure(execute({ databaseId: FAKE_DB, properties: { Nope: {} } }, ctx()), contract, FAKE_TOKEN);
  expect(e).toMatchObject({ code: "notion_refused", message: "Nope is not a property that exists." });
});

test("a 409 conflict: notion_refused", async () => {
  fake.script({ path: "/v1/pages", status: 409, body: { object: "error", status: 409, code: "conflict_error", message: "Conflict occurred while saving. Please try again." } });
  const e = await failure(execute({ databaseId: FAKE_DB, properties: name }, ctx()), contract, FAKE_TOKEN);
  expect(e.code).toBe("notion_refused");
});

test("a dropped connection: notion_unreachable, and the page may have been created", async () => {
  fake.script({ path: "/v1/pages", drop: true });
  const e = await failure(execute({ databaseId: FAKE_DB, properties: name }, ctx()), contract, FAKE_TOKEN);
  expect(e.code).toBe("notion_unreachable");
  expect(e.message).toContain("may have been created");
});
