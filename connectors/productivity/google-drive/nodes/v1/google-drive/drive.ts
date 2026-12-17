// The google-drive nodes' one call to the Drive API: the bearer token from the step's `drive` connection, a timeout,
// and Google's error answers mapped to the codes the contracts declare. No message carries the token.
export type DriveCtx = {
  stepStarts?: number | null;
  connections?: { drive?: { accessToken?: string; apiBase?: string } };
};

const TIMEOUT_MS = 60_000;
const RATE_LIMITED = new Set(["rateLimitExceeded", "userRateLimitExceeded"]); // Drive says these with a 403 too

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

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
    type = res.headers.get("content-type") ?? "application/octet-stream";
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e: any) {
    throw fail("google_drive_unreachable", `Google Drive did not answer (${e?.code ?? e?.name})${maybe}`);
  }
  if (status >= 200 && status < 300) return { bytes, type };
  let err: any = null;
  try {
    err = JSON.parse(new TextDecoder().decode(bytes)).error;
  } catch {}
  const said = String(err?.message ?? `HTTP ${status}`).replaceAll(conn.accessToken, "***");
  if (status === 401) throw fail("google_drive_unauthorized", said); // expired or revoked: refresh it and retry
  if (status === 429 || (status === 403 && RATE_LIMITED.has(err?.errors?.[0]?.reason))) throw fail("google_drive_rate_limited", said);
  if (status === 404) throw fail("google_drive_not_found", said);
  if (status >= 400 && status < 500) throw fail("google_drive_refused", said);
  throw fail("google_drive_unreachable", `${said}${maybe}`);
}

export const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));
