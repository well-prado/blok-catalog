// The google-sheets nodes against the fake Google Sheets: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/structure";
import deleteRows from "../nodes/v1/google-sheets/delete-rows/delete-rows";
import deleteRowsContract from "../nodes/v1/google-sheets/delete-rows/delete-rows.contract.json";
import addTab from "../nodes/v1/google-sheets/add-tab/add-tab";
import addTabContract from "../nodes/v1/google-sheets/add-tab/add-tab.contract.json";
import deleteTab from "../nodes/v1/google-sheets/delete-tab/delete-tab";
import deleteTabContract from "../nodes/v1/google-sheets/delete-tab/delete-tab.contract.json";
import copyTab from "../nodes/v1/google-sheets/copy-tab/copy-tab";
import copyTabContract from "../nodes/v1/google-sheets/copy-tab/copy-tab.contract.json";
import listNewRows from "../nodes/v1/google-sheets/list-new-rows/list-new-rows";
import listNewRowsContract from "../nodes/v1/google-sheets/list-new-rows/list-new-rows.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-sheets-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { sheets: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-sheets/delete-rows@1", () => {
  const input = { spreadsheetId: "s1", sheet: "Old", firstRow: 3, count: 2 };

  test("POST /v4/spreadsheets/s1:batchUpdate: what it sends and what it answers", async () => {
    const out = await deleteRows(input as any, ctx());
    expect(out).toEqual({ status: "deleted" } as any);
    fits(out, deleteRowsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v4/spreadsheets/s1:batchUpdate");
    expect(req.body).toEqual({ requests: [ { deleteDimension: { range: { sheetId: 55, dimension: "ROWS", startIndex: 2, endIndex: 4 } } } ] });
  });

  test("a step that has started before sends nothing: maybe_deleted", async () => {
    const out = await deleteRows(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_deleted");
    fits(out, deleteRowsContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a tab that is not there: not_found, with the ones that are", async () => {
    const e = await failure(deleteRows({ ...input, sheet: "Nope" }, ctx()), deleteRowsContract, conn);
    expect(e.code).toBe("not_found");
    expect(e.message).toContain("Leads, Old");
  });
});

describe("google-sheets/add-tab@1", () => {
  const input = { spreadsheetId: "s1", sheet: "2027", columns: [ "Name" ] };

  test("POST /v4/spreadsheets/s1:batchUpdate: what it sends and what it answers", async () => {
    const out = await addTab(input as any, ctx());
    expect(out).toEqual({ sheetId: 77 } as any);
    fits(out, addTabContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v4/spreadsheets/s1:batchUpdate");
    expect(req.body).toEqual({ requests: [ { updateCells: { start: { sheetId: 77, rowIndex: 0, columnIndex: 0 }, fields: "userEnteredValue", rows: [ { values: [ { userEnteredValue: { stringValue: "Name" } } ] } ] } } ] });
  });

  test("a name already there: conflict", async () => {
    fake.script({ path: "/v4/spreadsheets/s1:batchUpdate", status: 400, body: refusal(400, 'Invalid requests[0].addSheet: A sheet with the name "2027" already exists.') });
    expect((await failure(addTab(input, ctx()), addTabContract, conn)).code).toBe("conflict");
  });
});

describe("google-sheets/delete-tab@1", () => {
  const input = { spreadsheetId: "s1", sheet: "Old" };

  test("POST /v4/spreadsheets/s1:batchUpdate: what it sends and what it answers", async () => {
    const out = await deleteTab(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteTabContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v4/spreadsheets/s1:batchUpdate");
    expect(req.body).toEqual({ requests: [ { deleteSheet: { sheetId: 55 } } ] });
  });

  test("no such tab: nothing deleted, no error", async () => {
    expect(await deleteTab({ spreadsheetId: "s1", sheet: "Nope" }, ctx())).toEqual({ deleted: false });
  });
});

describe("google-sheets/copy-tab@1", () => {
  const input = { spreadsheetId: "s1", sheet: "Leads", newName: "Jan" };

  test("POST /v4/spreadsheets/s1:batchUpdate: what it sends and what it answers", async () => {
    const out = await copyTab(input as any, ctx());
    expect(out).toEqual({ status: "created", sheetId: 78 } as any);
    fits(out, copyTabContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v4/spreadsheets/s1:batchUpdate");
    expect(req.body).toEqual({ requests: [ { duplicateSheet: { sourceSheetId: 0, newSheetName: "Jan" } } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await copyTab(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, copyTabContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("google-sheets/list-new-rows@1", () => {
  const input = { spreadsheetId: "s1", sheet: "Leads", lastRow: 2 };

  test("GET /v4/spreadsheets/s1/values/'Leads'!A3%3AZZZ: what it sends and what it answers", async () => {
    const out = await listNewRows(input as any, ctx());
    expect(out).toEqual({ rows: [ { row: 3, values: { Name: "Ada", Age: "" } }, { row: 5, values: { Name: "Bob", Age: "40" } } ], lastRow: 5 } as any);
    fits(out, listNewRowsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v4/spreadsheets/s1/values/'Leads'!A3%3AZZZ");
  });

  test("the first run: where the sheet ends, no row", async () => {
    expect(await listNewRows({ spreadsheetId: "s1", sheet: "Leads" }, ctx())).toEqual({ rows: [], lastRow: 2 });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [deleteRows, { spreadsheetId: "s1", sheet: "Old", firstRow: 3, count: 2 }, deleteRowsContract, "/v4/spreadsheets/s1:batchUpdate"],
  [addTab, { spreadsheetId: "s1", sheet: "2027", columns: [ "Name" ] }, addTabContract, "/v4/spreadsheets/s1:batchUpdate"],
  [deleteTab, { spreadsheetId: "s1", sheet: "Old" }, deleteTabContract, "/v4/spreadsheets/s1:batchUpdate"],
  [copyTab, { spreadsheetId: "s1", sheet: "Leads", newName: "Jan" }, copyTabContract, "/v4/spreadsheets/s1:batchUpdate"],
  [listNewRows, { spreadsheetId: "s1", sheet: "Leads", lastRow: 2 }, listNewRowsContract, "/v4/spreadsheets/s1/values/'Leads'!A3%3AZZZ"],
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
    const e: any = await run(input, ctx({ connections: { sheets: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
