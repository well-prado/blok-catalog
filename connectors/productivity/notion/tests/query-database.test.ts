// notion/query-database@1 against the fake Notion API.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { CREATED, FAKE_DB, FAKE_TOKEN, startFakeNotion } from "../fake/server";
import contract from "../nodes/v1/notion/query-database/query-database.contract.json";
import execute from "../nodes/v1/notion/query-database/query-database";
import { failure, fits } from "./contract";

const fake = startFakeNotion();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = { stepKey: "run_1:query", attempt: 1, stepStarts: 1, connections: { notion: { token: FAKE_TOKEN, apiBase: fake.url } } };
const seed = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const id = `00000000-0000-4000-8000-00000000000${i}`;
    fake.pages.set(id, { object: "page", id, created_time: CREATED, last_edited_time: CREATED, archived: false, url: `u${i}`, properties: { Score: { number: i } } });
    return id;
  });

test("forwards filter, sorts and page size, and answers pages with a cursor to the next", async () => {
  const ids = seed(3);
  const filter = { property: "Score", number: { greater_than: 0 } };
  const sorts = [{ property: "Score", direction: "descending" }];
  const out = await execute({ databaseId: FAKE_DB, filter, sorts, pageSize: 2 }, ctx);
  fits(out, contract.output);
  expect(out).toEqual({
    results: [
      { id: ids[0]!, url: "u0", createdTime: CREATED, lastEditedTime: CREATED, archived: false, properties: { Score: { number: 0 } } },
      { id: ids[1]!, url: "u1", createdTime: CREATED, lastEditedTime: CREATED, archived: false, properties: { Score: { number: 1 } } },
    ],
    nextCursor: ids[2]!,
    hasMore: true,
  });
  expect(fake.requests[0]).toMatchObject({
    method: "POST",
    path: `/v1/databases/${FAKE_DB}/query`,
    body: { filter, sorts, page_size: 2 },
  });
  expect(fake.requests[0]!.headers.get("notion-version")).toBe("2022-06-28");
});

test("startCursor reads the next page; the last page has no cursor", async () => {
  const ids = seed(3);
  const out = await execute({ databaseId: FAKE_DB, pageSize: 2, startCursor: ids[2]! }, ctx);
  expect(out.results.map((p) => p.id)).toEqual([ids[2]!]);
  expect(out).toMatchObject({ nextCursor: null, hasMore: false });
  expect(fake.requests[0]!.body).toEqual({ page_size: 2, start_cursor: ids[2]! });
});

test("an empty database answers no results", async () => {
  expect(await execute({ databaseId: FAKE_DB }, ctx)).toEqual({ results: [], nextCursor: null, hasMore: false });
});

test("an unknown database: notion_not_found", async () => {
  expect((await failure(execute({ databaseId: "0000" }, ctx), contract, FAKE_TOKEN)).code).toBe("notion_not_found");
});

test("a bad cursor: notion_refused", async () => {
  const e = await failure(execute({ databaseId: FAKE_DB, startCursor: "nope" }, ctx), contract, FAKE_TOKEN);
  expect(e).toMatchObject({ code: "notion_refused", message: "start_cursor provided is invalid: nope" });
});
