// The google-drive nodes' one call to the Drive API: the bearer token from the step's `drive` connection, a timeout,
// and Google's error answers mapped to the catalog's common codes (STANDARD.md). No message carries the token.
export type DriveCtx = {
  stepStarts?: number | null;
  connections?: { drive?: { accessToken?: string; apiBase?: string } };
};

const TIMEOUT_MS = 60_000;
const RATE_LIMITED = new Set(["rateLimitExceeded", "userRateLimitExceeded"]); // Drive says these with a 403 too
const QUOTA = new Set(["storageQuotaExceeded"]); // the account's storage is full: it does not come back by itself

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

// The answer's bytes and type. `maybe` ends the message of a failure after which the write may still have happened.
export async function drive(
  ctx: DriveCtx,
  method: string,
  path: string,
  send: { body?: BodyInit; type?: string; maybe?: string } = {},
): Promise<{ bytes: Uint8Array; type: string }> {
  const conn = ctx.connections?.drive;
  if (!conn?.accessToken) throw new Error("the drive connection has no accessToken field");
  const base = (conn.apiBase ?? "https://www.googleapis.com").replace(/\/+$/, "");
  const maybe = send.maybe ?? "";
  let status: number;
  let wait: string | null;
  let type: string;
  let bytes: Uint8Array;
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${conn.accessToken}`, ...(send.type ? { "content-type": send.type } : {}) },
      body: send.body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    wait = res.headers.get("retry-after");
    type = res.headers.get("content-type") ?? "application/octet-stream";
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e: any) {
    throw fail("upstream_unavailable", `Google Drive did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  if (status >= 200 && status < 300) return { bytes, type };
  let err: any = null;
  try {
    err = JSON.parse(new TextDecoder().decode(bytes)).error;
  } catch {}
  const said = String(err?.message ?? `HTTP ${status}`).replaceAll(conn.accessToken, "***") + (wait ? ` (retry after ${wait} s)` : "");
  if (status === 401) throw fail("unauthorized", said); // expired or revoked: refresh it and retry
  if (status === 429 || (status === 403 && RATE_LIMITED.has(err?.errors?.[0]?.reason))) throw fail("rate_limited", said);
  if (status === 403 && QUOTA.has(err?.errors?.[0]?.reason)) throw fail("quota_exceeded", said);
  // A Docs Editors file has no bytes to download: Drive's own rule, not a missing permission.
  if (status === 403 && err?.errors?.[0]?.reason === "fileNotDownloadable") throw fail("provider_rejected", said);
  if (status === 404) throw fail("not_found", said);
  if (status < 500) throw fail(refusedCode(status), said);
  throw fail("upstream_unavailable", `${said}${maybe}`);
}

export const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));

// A call about a file's or folder's data, those in shared drives included, and its JSON answer.
export async function fileCall(
  ctx: DriveCtx, method: string, path: string, query: Record<string, string>, body?: unknown, maybe = "", root = "/drive/v3/files",
): Promise<any> {
  const q = new URLSearchParams({ ...query, supportsAllDrives: "true" });
  const send = body === undefined ? { maybe } : { body: JSON.stringify(body), type: "application/json", maybe };
  return json((await drive(ctx, method, `${root}${path}?${q}`, send)).bytes);
}

export const FIELDS = "id,name,mimeType,size,modifiedTime,parents,webViewLink,trashed";
export const fileOf = (f: any) => ({
  id: String(f.id), name: f.name ?? "", mimeType: f.mimeType ?? "", size: f.size === undefined ? null : Number(f.size), modifiedTime: f.modifiedTime ?? "",
  parents: (f.parents ?? []) as string[], url: f.webViewLink ?? "", trashed: Boolean(f.trashed),
});
