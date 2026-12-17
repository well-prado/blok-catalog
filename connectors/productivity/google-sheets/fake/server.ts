// A fake Google Sheets API v4 (spreadsheets.values get, append and update) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the sheets connection's apiBase and accessToken)
// Answers follow the documented shapes: ValueRange, AppendValuesResponse, UpdateValuesResponse, and Google's
// {error: {code, message, status}} on failure. One spreadsheet, SHEET_ID, with one tab, Sheet1.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "ya29.fake-sheets-token";
export const NO_SCOPE_TOKEN = "ya29.fake-sheets-no-scope"; // a valid token without the spreadsheets scope: 403
export const SHEET_ID = "1FakeSpreadsheetId";

export const seed = () => ({
  Sheet1: [
    ["name", "email", "plan"],
    ["Ana", "ana@example.com", "pro"],
    ["Bruno", "bruno@example.com"], // Sheets drops trailing empty cells
  ],
});

const googleError = (code: number, status: string, message: string) =>
  Response.json({ error: { code, message, status } }, { status: code });

const colIndex = (letters: string) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const colName = (i: number): string => (i < 26 ? "" : colName(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const a1 = (sheet: string, r0: number, c0: number, r1: number, c1: number) =>
  `${sheet}!${colName(c0)}${r0 + 1}:${colName(c1)}${r1 + 1}`;

// "Sheet1", "Sheet1!A1:C3", "Sheet1!A:C", "'My tab'!B2:D": the sheet and an inclusive box (open ends: Infinity).
function parseRange(range: string, sheets: Record<string, string[][]>) {
  const m = /^(?:'((?:[^']|'')+)'|([^!:']+))(?:!([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?)?$/.exec(range);
  const sheet = m && (m[1]?.replaceAll("''", "'") ?? m[2]!);
  if (!m || !sheet || !sheets[sheet]) return null;
  const [, , , c0 = "", r0 = "", c1, r1] = m;
  return {
    sheet,
    r0: r0 ? Number(r0) - 1 : 0,
    c0: c0 ? colIndex(c0) : 0,
    r1: r1 ? Number(r1) - 1 : c1 === undefined && r0 ? Number(r0) - 1 : Infinity,
    c1: c1 ? colIndex(c1) : c1 === undefined && c0 ? colIndex(c0) : Infinity,
  };
}

export function startFakeSheets() {
  let sheets = seed();
  const http = startFakeHttp((req) => {
    const auth = req.headers.get("authorization");
    if (auth === `Bearer ${NO_SCOPE_TOKEN}`) return googleError(403, "PERMISSION_DENIED", "Request had insufficient authentication scopes.");
    if (auth !== `Bearer ${FAKE_TOKEN}`)
      return googleError(401, "UNAUTHENTICATED", "Request had invalid authentication credentials. Expected OAuth 2 access token, login cookie or other valid authentication credential.");
    const m = /^\/v4\/spreadsheets\/([^/]+)\/values\/([^/]+)$/.exec(req.path);
    if (!m) return googleError(404, "NOT_FOUND", "Requested entity was not found.");
    if (decodeURIComponent(m[1]!) !== SHEET_ID) return googleError(404, "NOT_FOUND", "Requested entity was not found.");
    const appending = m[2]!.endsWith(":append");
    const rangeText = decodeURIComponent(appending ? m[2]!.slice(0, -":append".length) : m[2]!);
    const r = parseRange(rangeText, sheets);
    if (!r) return googleError(400, "INVALID_ARGUMENT", `Unable to parse range: ${rangeText}`);
    const grid = sheets[r.sheet as keyof typeof sheets];

    if (req.method === "GET" && !appending) {
      const values = grid
        .slice(r.r0, r.r1 + 1)
        .map((row) => row.slice(r.c0, r.c1 + 1))
        .map((row) => row.slice(0, row.findLastIndex((v) => v !== "") + 1));
      while (values.length && !values.at(-1)!.length) values.pop();
      return Response.json({ range: rangeText, majorDimension: "ROWS", ...(values.length ? { values } : {}) });
    }

    const option = req.query.get("valueInputOption");
    if (!option) return googleError(400, "INVALID_ARGUMENT", "'valueInputOption' is required but not specified");
    if (option !== "RAW" && option !== "USER_ENTERED")
      return googleError(400, "INVALID_ARGUMENT", `Invalid value at 'value_input_option' (${option})`);
    const values: unknown[][] = req.body?.values ?? [];
    const width = Math.max(0, ...values.map((row) => row.length));
    const write = (top: number, left: number) => {
      values.forEach((row, i) => {
        const line = (grid[top + i] ??= []);
        row.forEach((v, j) => {
          while (line.length < left + j) line.push("");
          line[left + j] = String(v);
        });
      });
      for (let i = 0; i < grid.length; i++) grid[i] ??= [];
      return { updatedRange: a1(r.sheet, top, left, top + values.length - 1, left + width - 1), updatedRows: values.length, updatedColumns: width, updatedCells: values.reduce((n, row) => n + row.length, 0) };
    };

    if (req.method === "POST" && appending) {
      const last = grid.findLastIndex((row) => row.some((v) => v !== ""));
      const tableRange = last < 0 ? undefined : a1(r.sheet, 0, 0, last, Math.max(...grid.map((row) => row.length)) - 1);
      const updates = write(last + 1, r.c0);
      return Response.json({ spreadsheetId: SHEET_ID, ...(tableRange ? { tableRange } : {}), updates: { spreadsheetId: SHEET_ID, ...updates } });
    }
    if (req.method === "PUT" && !appending) {
      if (values.length > r.r1 - r.r0 + 1 || width > r.c1 - r.c0 + 1)
        return googleError(400, "INVALID_ARGUMENT", `Requested writing within range [${rangeText}], but tried writing beyond it.`);
      return Response.json({ spreadsheetId: SHEET_ID, ...write(r.r0, r.c0) });
    }
    return googleError(404, "NOT_FOUND", "Requested entity was not found.");
  });
  return {
    ...http,
    sheets: () => sheets,
    reset: () => {
      http.reset();
      sheets = seed();
    },
  };
}

if (import.meta.main) {
  const fake = startFakeSheets();
  console.log(`fake Google Sheets on ${fake.url}  (accessToken: ${FAKE_TOKEN}, spreadsheetId: ${SHEET_ID})`);
}
