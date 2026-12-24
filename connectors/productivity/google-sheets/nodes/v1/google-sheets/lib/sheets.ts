// The google-sheets nodes' one call to the Sheets API: the bearer token from the step's `sheets` connection, a
// timeout, and Google's error answers mapped to the catalog's common codes (STANDARD.md). No message carries the token.
export type SheetsCtx = {
  stepStarts?: number | null;
  connections?: { sheets?: { accessToken?: string; apiBase?: string } };
};
export type Cell = string | number | boolean;

const TIMEOUT_MS = 30_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// A refused request's HTTP status as the catalog's common code (STANDARD.md).
const refusedCode = (status: number) =>
  status === 400 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 403 ? "forbidden"
  : status === 404 ? "not_found"
  : status === 409 || status === 412 ? "conflict"
  : "provider_rejected";

// `maybe` ends the message of a failure after which the write may still have happened.
export async function sheets(ctx: SheetsCtx, method: string, path: string, body?: unknown, maybe = ""): Promise<any> {
  const conn = ctx.connections?.sheets;
  if (!conn?.accessToken) throw new Error("the sheets connection has no accessToken field");
  const base = (conn.apiBase ?? "https://sheets.googleapis.com").replace(/\/+$/, "");
  let status: number;
  let wait: string | null;
  let text: string;
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${conn.accessToken}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    wait = res.headers.get("retry-after");
    text = await res.text();
  } catch (e: any) {
    throw fail("upstream_unavailable", `Google Sheets did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (status >= 200 && status < 300) return json;
  const said = String(json?.error?.message ?? `HTTP ${status}`).replaceAll(conn.accessToken, "***") + (wait ? ` (retry after ${wait} s)` : "");
  if (status === 401) throw fail("unauthorized", said); // expired or revoked: refresh it and retry
  if (status === 429) throw fail("rate_limited", said);
  if (status === 404) throw fail("not_found", said);
  if (status < 500) throw fail(refusedCode(status), said);
  throw fail("upstream_unavailable", `${said}${maybe}`);
}

// A range is one path segment: its ":" and spaces are escaped, its "!" and quotes are not.
export const valuesPath = (spreadsheetId: string, range: string) =>
  `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`;

// A tab's name as a range: quoted, so spaces and "!" in it are the name's.
export const tab = (name: string) => `'${name.replaceAll("'", "''")}'`;

// A tab read as a table: row 1 names the columns, and each later row that has something comes by those names.
export function table(got: any): { columns: string[]; rows: { row: number; values: Record<string, string> }[] } {
  const [head = [], ...rest]: string[][] = got?.values ?? [];
  const columns = head.map(String);
  const rows = rest.map((cells, i) => ({ row: i + 2, values: Object.fromEntries(columns.map((c, at) => [c, String(cells[at] ?? "")])), empty: !cells.length }));
  return { columns, rows: rows.filter((r) => !r.empty).map(({ row, values }) => ({ row, values })) };
}

export const batch = (ctx: SheetsCtx, spreadsheetId: string, requests: object[], maybe = "") =>
  sheets(ctx, "POST", `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`, { requests }, maybe);

// A tab's number, which changes to the spreadsheet's structure ask for, from its name.
export async function tabId(ctx: SheetsCtx, spreadsheetId: string, name: string): Promise<number> {
  const got = await sheets(ctx, "GET", `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`);
  const tabs: { sheetId: number; title: string }[] = (got.sheets ?? []).map((x: any) => x.properties);
  const found = tabs.find((x) => x.title === name);
  if (!found) throw fail("not_found", `no tab is named "${name}"; there are: ${tabs.map((x) => x.title).join(", ")}`);
  return found.sheetId ?? 0;
}
