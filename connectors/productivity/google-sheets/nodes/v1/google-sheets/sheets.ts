// The google-sheets nodes' one call to the Sheets API: the bearer token from the step's `sheets` connection, a
// timeout, and Google's error answers mapped to the codes the contracts declare. No message carries the token.
export type SheetsCtx = {
  stepStarts?: number | null;
  connections?: { sheets?: { accessToken?: string; apiBase?: string } };
};
export type Cell = string | number | boolean;

const TIMEOUT_MS = 30_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// `maybe` ends the message of a failure after which the write may still have happened.
export async function sheets(ctx: SheetsCtx, method: string, path: string, body?: unknown, maybe = ""): Promise<any> {
  const conn = ctx.connections?.sheets;
  if (!conn?.accessToken) throw new Error("the sheets connection has no accessToken field");
  const base = (conn.apiBase ?? "https://sheets.googleapis.com").replace(/\/+$/, "");
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${conn.accessToken}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    throw fail("google_sheets_unreachable", `Google Sheets did not answer (${e?.code ?? e?.name})${maybe}`);
  }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (status >= 200 && status < 300) return json;
  const said = String(json?.error?.message ?? `HTTP ${status}`).replaceAll(conn.accessToken, "***");
  if (status === 401) throw fail("google_sheets_unauthorized", said); // expired or revoked: refresh it and retry
  if (status === 429) throw fail("google_sheets_rate_limited", said);
  if (status === 404) throw fail("google_sheets_not_found", said);
  if (status >= 400 && status < 500) throw fail("google_sheets_refused", said);
  throw fail("google_sheets_unreachable", `${said}${maybe}`);
}

// A range is one path segment: its ":" and spaces are escaped, its "!" and quotes are not.
export const valuesPath = (spreadsheetId: string, range: string) =>
  `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`;
