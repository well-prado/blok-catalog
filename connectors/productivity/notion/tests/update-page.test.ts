// notion/update-page@1 against the fake Notion API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { EDITED, FAKE_DB, FAKE_TOKEN, startFakeNotion } from "../fake/server";
import contract from "../nodes/v1/notion/update-page/update-page.contract.json";
import execute from "../nodes/v1/notion/update-page/update-page";
import create from "../nodes/v1/notion/create-page/create-page";
import { failure, fits } from "./contract";

const fake = startFakeNotion();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (stepStarts = 1) => ({ stepKey: "run_1:update", attempt: stepStarts, stepStarts, connections: { notion: { token: FAKE_TOKEN, apiBase: fake.url } } });
const newPage = async () =>
  (await create({ databaseId: FAKE_DB, properties: { Name: { title: [{ text: { content: "Ada" } }] } } }, ctx())).id!;
const open = { Status: { select: { name: "Open" } } };

test("sets the given properties, keeps the others, and answers the page", async () => {
  const id = await newPage();
  const out = await execute({ pageId: id, properties: open }, ctx());
  fits(out, contract.output);
  expect(out).toEqual({ id, url: `https://www.notion.so/${id.replaceAll("-", "")}`, lastEditedTime: EDITED, archived: false });
  expect(fake.requestsTo("/v1/pages/*", "PATCH")[0]!.body).toEqual({ properties: open });
  expect(Object.keys(fake.pages.get(id).properties)).toEqual(["Name", "Status"]);
});

test("a replayed step updates again to the same state (idempotent, no maybe_ answer)", async () => {
  const id = await newPage();
  const first = await execute({ pageId: id, properties: open }, ctx(1));
  expect(await execute({ pageId: id, properties: open }, ctx(2))).toEqual(first);
  expect(fake.pages.get(id).properties.Status).toEqual(open.Status);
});

test("archives and restores a page", async () => {
  const id = await newPage();
  expect(await execute({ pageId: id, archived: true }, ctx())).toMatchObject({ archived: true });
  expect(await execute({ pageId: id, archived: false }, ctx())).toMatchObject({ archived: false });
});

test("editing an archived page: notion_refused", async () => {
  const id = await newPage();
  await execute({ pageId: id, archived: true }, ctx());
  const e = await failure(execute({ pageId: id, properties: open }, ctx()), contract, FAKE_TOKEN);
  expect(e.code).toBe("notion_refused");
  expect(e.message).toContain("archived");
});

test("an unknown page: notion_not_found", async () => {
  expect((await failure(execute({ pageId: "nope", properties: open }, ctx()), contract, FAKE_TOKEN)).code).toBe("notion_not_found");
});
