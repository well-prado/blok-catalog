// google-sheets nodes against the fake Sheets API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, NO_SCOPE_TOKEN, SHEET_ID, startFakeSheets } from "../fake/server";
import appendContract from "../nodes/v1/google-sheets/append-rows/append-rows.contract.json";
import appendRows from "../nodes/v1/google-sheets/append-rows/append-rows";
import readContract from "../nodes/v1/google-sheets/read-rows/read-rows.contract.json";
import readRows from "../nodes/v1/google-sheets/read-rows/read-rows";
import updateContract from "../nodes/v1/google-sheets/update-range/update-range.contract.json";
import updateRange from "../nodes/v1/google-sheets/update-range/update-range";

const fake = startFakeSheets();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:sheet",
  attempt: 1,
  stepStarts: 1,
  connections: { sheets: { accessToken: FAKE_TOKEN, apiBase: fake.url } },
  ...over,
});
const withToken = (accessToken: string, apiBase = fake.url) => ctx({ connections: { sheets: { accessToken, apiBase } } });

// The thrown error, checked for a declared code and for never carrying the token.
async function failure(p: Promise<unknown>, contract: { errors: string[] }, token = FAKE_TOKEN) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(token);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("read-rows", () => {
  test("reads the rows as Sheets gives them, with the token as a bearer header", async () => {
    const out = await readRows({ spreadsheetId: SHEET_ID, range: "Sheet1!A1:C3" }, ctx());
    expect(out).toEqual({
      range: "Sheet1!A1:C3",
      rows: [["name", "email", "plan"], ["Ana", "ana@example.com", "pro"], ["Bruno", "bruno@example.com"]],
    });
    fitsContract(out, readContract);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]!.method).toBe("GET");
    expect(fake.requests[0]!.path).toBe(`/v4/spreadsheets/${SHEET_ID}/values/Sheet1!A1%3AC3`);
    expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  });

  test("headers: records keyed by the first row, a missing cell an empty string", async () => {
    const out = await readRows({ spreadsheetId: SHEET_ID, range: "Sheet1", headers: true }, ctx());
    expect(out.records).toEqual([
      { name: "Ana", email: "ana@example.com", plan: "pro" },
      { name: "Bruno", email: "bruno@example.com", plan: "" },
    ]);
    expect(out.rows).toHaveLength(3);
    fitsContract(out, readContract);
  });

  test("an empty range: no rows (Sheets omits values)", async () => {
    const out = await readRows({ spreadsheetId: SHEET_ID, range: "Sheet1!A10:C12", headers: true }, ctx());
    expect(out).toEqual({ range: "Sheet1!A10:C12", rows: [], records: [] });
  });

  test("a tab that does not exist: invalid_input, in Google's words", async () => {
    const e = await failure(readRows({ spreadsheetId: SHEET_ID, range: "Nope!A1:B2" }, ctx()), readContract);
    expect(e).toMatchObject({ code: "invalid_input", message: "Unable to parse range: Nope!A1:B2" });
  });
});

describe("append-rows", () => {
  test("appends after the table once, RAW by default, and answers where", async () => {
    const out = await appendRows({ spreadsheetId: SHEET_ID, range: "Sheet1", rows: [["Caio", "caio@example.com", 3]] }, ctx());
    expect(out).toEqual({ status: "appended", spreadsheetId: SHEET_ID, updatedRange: "Sheet1!A4:C4", updatedRows: 1, updatedCells: 3 });
    fitsContract(out, appendContract);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]).toMatchObject({ method: "POST", path: `/v4/spreadsheets/${SHEET_ID}/values/Sheet1:append`, body: { majorDimension: "ROWS", values: [["Caio", "caio@example.com", 3]] } });
    expect(fake.requests[0]!.query.get("valueInputOption")).toBe("RAW");
    expect(fake.sheets().Sheet1[3]).toEqual(["Caio", "caio@example.com", "3"]);
  });

  test("valueInputOption USER_ENTERED is passed through", async () => {
    await appendRows({ spreadsheetId: SHEET_ID, range: "Sheet1!A:C", rows: [["=1+1"]], valueInputOption: "USER_ENTERED" }, ctx());
    expect(fake.requests[0]!.query.get("valueInputOption")).toBe("USER_ENTERED");
  });

  test("a step that started before appends nothing and answers maybe_appended", async () => {
    const out = await appendRows({ spreadsheetId: SHEET_ID, range: "Sheet1", rows: [["x"]] }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ status: "maybe_appended", spreadsheetId: SHEET_ID });
    fitsContract(out, appendContract);
    expect(fake.requests).toHaveLength(0);
  });

  test("outside a run (stepStarts null) it appends", async () => {
    const out = await appendRows({ spreadsheetId: SHEET_ID, range: "Sheet1", rows: [["x"]] }, ctx({ stepStarts: null, stepKey: null }));
    expect(out.status).toBe("appended");
  });

  test("a 5xx says the rows may have been appended", async () => {
    fake.script({ path: "/v4/spreadsheets/*/values/*", status: 503, body: { error: { code: 503, message: "The service is currently unavailable.", status: "UNAVAILABLE" } } });
    const e = await failure(appendRows({ spreadsheetId: SHEET_ID, range: "Sheet1", rows: [["x"]] }, ctx()), appendContract);
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been appended");
  });
});

describe("update-range", () => {
  test("writes the box and answers what changed", async () => {
    const out = await updateRange({ spreadsheetId: SHEET_ID, range: "Sheet1!C3", rows: [["free"]] }, ctx());
    expect(out).toEqual({ spreadsheetId: SHEET_ID, updatedRange: "Sheet1!C3:C3", updatedRows: 1, updatedColumns: 1, updatedCells: 1 });
    fitsContract(out, updateContract);
    expect(fake.requests[0]).toMatchObject({ method: "PUT", path: `/v4/spreadsheets/${SHEET_ID}/values/Sheet1!C3`, body: { range: "Sheet1!C3", majorDimension: "ROWS", values: [["free"]] } });
    expect(fake.requests[0]!.query.get("valueInputOption")).toBe("RAW");
    expect(fake.sheets().Sheet1[2]).toEqual(["Bruno", "bruno@example.com", "free"]);
  });

  test("idempotent by nature: a step that started before writes again, the same cells", async () => {
    const input = { spreadsheetId: SHEET_ID, range: "Sheet1!A2:B2", rows: [["Ana", "ana@new.example.com"]] };
    await updateRange(input, ctx());
    const out = await updateRange(input, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out.updatedCells).toBe(2);
    expect(fake.sheets().Sheet1[1]).toEqual(["Ana", "ana@new.example.com", "pro"]);
  });

  test("more values than the range holds: invalid_input", async () => {
    const e = await failure(updateRange({ spreadsheetId: SHEET_ID, range: "Sheet1!A1:A1", rows: [["a", "b"]] }, ctx()), updateContract);
    expect(e.code).toBe("invalid_input");
  });
});

// The failures every node maps the same way: the fake answers 401, 403 and 404 by itself; a test scripts the rest.
const nodes = [
  { name: "read-rows", contract: readContract, run: (c: any, id = SHEET_ID) => readRows({ spreadsheetId: id, range: "Sheet1!A1:C3" }, c) },
  { name: "append-rows", contract: appendContract, run: (c: any, id = SHEET_ID) => appendRows({ spreadsheetId: id, range: "Sheet1", rows: [["x"]] }, c) },
  { name: "update-range", contract: updateContract, run: (c: any, id = SHEET_ID) => updateRange({ spreadsheetId: id, range: "Sheet1!A1", rows: [["x"]] }, c) },
];

describe.each(nodes)("$name errors", ({ contract, run }) => {
  test("an expired token: unauthorized, and the message does not carry it", async () => {
    const e = await failure(run(withToken("ya29.expired-token")), contract, "ya29.expired-token");
    expect(e.code).toBe("unauthorized");
  });

  test("a token without the scope: forbidden", async () => {
    const e = await failure(run(withToken(NO_SCOPE_TOKEN)), contract, NO_SCOPE_TOKEN);
    expect(e).toMatchObject({ code: "forbidden", message: "Request had insufficient authentication scopes." });
  });

  test("an unknown spreadsheet: not_found", async () => {
    expect((await failure(run(ctx(), "missing-sheet"), contract)).code).toBe("not_found");
  });

  test("429: rate_limited, in Google's words", async () => {
    fake.script({ path: "/v4/spreadsheets/*/values/*", status: 429, body: { error: { code: 429, message: "Quota exceeded for quota metric 'Requests'.", status: "RESOURCE_EXHAUSTED" } } });
    const e = await failure(run(ctx()), contract);
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("Quota exceeded");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/v4/spreadsheets/*/values/*", status: 500 });
    expect((await failure(run(ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v4/spreadsheets/*/values/*", drop: true, times: 2 });
    expect((await failure(run(ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(run(withToken(FAKE_TOKEN, "http://127.0.0.1:1")), contract)).code).toBe("upstream_unavailable");
  });

  test("no accessToken in the connection: a configuration error, nothing sent", async () => {
    const e: any = await run(ctx({ connections: { sheets: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

// Each refused HTTP status answers its common code (STANDARD.md), in Google's words.
const REFUSED = [[400, "invalid_input"], [403, "forbidden"], [404, "not_found"], [409, "conflict"], [410, "provider_rejected"]] as const;
for (const { name, contract, run } of nodes)
  test(`${name}: each refused status answers its common code`, async () => {
    for (const [status, code] of REFUSED) {
      fake.reset();
      fake.script({ path: "/v4/spreadsheets/*/values/*", status, body: { error: { code: status, message: `said ${status}` } }, times: 2 });
      const e = await failure(run(ctx()), contract);
      expect([status, e.code, e.message]).toEqual([status, code, `said ${status}`]);
    }
  });
