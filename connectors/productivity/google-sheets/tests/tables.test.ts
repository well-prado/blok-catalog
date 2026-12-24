// The google-sheets nodes against the fake Google Sheets: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/tables";
import findRows from "../nodes/v1/google-sheets/find-rows/find-rows";
import findRowsContract from "../nodes/v1/google-sheets/find-rows/find-rows.contract.json";
import upsertRow from "../nodes/v1/google-sheets/upsert-row/upsert-row";
import upsertRowContract from "../nodes/v1/google-sheets/upsert-row/upsert-row.contract.json";
import clearRange from "../nodes/v1/google-sheets/clear-range/clear-range";
import clearRangeContract from "../nodes/v1/google-sheets/clear-range/clear-range.contract.json";
import listTabs from "../nodes/v1/google-sheets/list-tabs/list-tabs";
import listTabsContract from "../nodes/v1/google-sheets/list-tabs/list-tabs.contract.json";
import createSpreadsheet from "../nodes/v1/google-sheets/create-spreadsheet/create-spreadsheet";
import createSpreadsheetContract from "../nodes/v1/google-sheets/create-spreadsheet/create-spreadsheet.contract.json";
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

describe("google-sheets/find-rows@1", () => {
  const input = { spreadsheetId: "s1", sheet: "Leads", where: { plan: "pro" } };

  test("GET /v4/spreadsheets/s1/values/'Leads': what it sends and what it answers", async () => {
    const out = await findRows(input as any, ctx());
    expect(out).toEqual({ rows: [ { row: 2, values: { email: "ana@example.com", plan: "pro" } } ], found: 1 } as any);
    fits(out, findRowsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v4/spreadsheets/s1/values/'Leads'");
  });

  test("a column that is not there: invalid_input", async () => {
    expect((await failure(findRows({ ...input, where: { nope: 1 } }, ctx()), findRowsContract, conn)).code).toBe("invalid_input");
  });
});

describe("google-sheets/upsert-row@1", () => {
  const input = { spreadsheetId: "s1", sheet: "Leads", key: "email", values: { email: "bob@example.com", plan: "pro" } };

  test("PUT /v4/spreadsheets/s1/values/'Leads'!A3: what it sends and what it answers", async () => {
    const out = await upsertRow(input as any, ctx());
    expect(out).toEqual({ status: "updated", row: 3 } as any);
    fits(out, upsertRowContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/v4/spreadsheets/s1/values/'Leads'!A3");
    expect(Object.fromEntries(req.query)).toEqual({ valueInputOption: "RAW" });
    expect(req.body).toEqual({ majorDimension: "ROWS", values: [ [ "bob@example.com", "pro" ] ] });
  });

  test("a key that is not there is added; columns not given are left alone", async () => {
    expect(await upsertRow({ ...input, values: { email: "new@example.com" } }, ctx())).toEqual({ status: "created", row: 4 });
    expect(fake.requests[1]!.path).toBe("/v4/spreadsheets/s1/values/'Leads'!A1:append");
    expect(fake.requests[1]!.body.values).toEqual([["new@example.com", null]]);
  });

  test("values without the key, or an unknown column: invalid_input, nothing written", async () => {
    for (const values of [{ plan: "pro" }, { email: "a", nope: 1 }]) expect((await failure(upsertRow({ ...input, values }, ctx()), upsertRowContract, conn)).code).toBe("invalid_input");
    expect(fake.requests.filter((r) => r.method !== "GET")).toHaveLength(0);
  });
});

describe("google-sheets/clear-range@1", () => {
  const input = { spreadsheetId: "s1", range: "Leads!A2:Z" };

  test("POST /v4/spreadsheets/s1/values/Leads!A2%3AZ:clear: what it sends and what it answers", async () => {
    const out = await clearRange(input as any, ctx());
    expect(out).toEqual({ clearedRange: "Leads!A2:Z100" } as any);
    fits(out, clearRangeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v4/spreadsheets/s1/values/Leads!A2%3AZ:clear");
  });
});

describe("google-sheets/list-tabs@1", () => {
  const input = { spreadsheetId: "s1" };

  test("GET /v4/spreadsheets/s1: what it sends and what it answers", async () => {
    const out = await listTabs(input as any, ctx());
    expect(out).toEqual({ title: "CRM", url: "https://sheets/s1", tabs: [ { id: 0, title: "Leads", rows: 100, columns: 26 } ] } as any);
    fits(out, listTabsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v4/spreadsheets/s1");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "properties.title,spreadsheetUrl,sheets.properties" });
  });
});

describe("google-sheets/create-spreadsheet@1", () => {
  const input = { title: "CRM", tabs: [ { title: "Leads", columns: [ "email" ] } ] };

  test("POST /v4/spreadsheets: what it sends and what it answers", async () => {
    const out = await createSpreadsheet(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "s1", url: "https://sheets/s1" } as any);
    fits(out, createSpreadsheetContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v4/spreadsheets");
    expect(req.body).toEqual({ properties: { title: "CRM" }, sheets: [ { properties: { title: "Leads" }, data: [ { startRow: 0, startColumn: 0, rowData: [ { values: [ { userEnteredValue: { stringValue: "email" } } ] } ] } ] } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createSpreadsheet(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createSpreadsheetContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [findRows, { spreadsheetId: "s1", sheet: "Leads", where: { plan: "pro" } }, findRowsContract, "/v4/spreadsheets/s1/values/'Leads'"],
  [upsertRow, { spreadsheetId: "s1", sheet: "Leads", key: "email", values: { email: "bob@example.com", plan: "pro" } }, upsertRowContract, "/v4/spreadsheets/s1/values/'Leads'"],
  [clearRange, { spreadsheetId: "s1", range: "Leads!A2:Z" }, clearRangeContract, "/v4/spreadsheets/s1/values/Leads!A2%3AZ:clear"],
  [listTabs, { spreadsheetId: "s1" }, listTabsContract, "/v4/spreadsheets/s1"],
  [createSpreadsheet, { title: "CRM", tabs: [ { title: "Leads", columns: [ "email" ] } ] }, createSpreadsheetContract, "/v4/spreadsheets"],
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
