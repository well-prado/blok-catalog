// firebase/firestore-get@1: reads one Cloud Firestore document (REST v1 documents.get, (default) database) and
// answers its fields as plain JSON. The project and access token come only from the step's `firebase` connection.
// It only reads, so it runs on every start.

type Input = { path: string };
type Ctx = { connections?: { firebase?: { projectId?: string; accessToken?: string; apiBase?: string } } };
type Output = { path: string; data: Record<string, unknown>; createTime: string; updateTime: string };
type Value = Record<string, any>;

const TIMEOUT_MS = 10_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// An HTTP status as the catalog's common code (STANDARD.md).
const codeFor = (status: number) =>
  status === 400 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 403 ? "forbidden"
  : status === 404 ? "not_found"
  : status === 429 ? "rate_limited"
  : status >= 500 ? "upstream_unavailable"
  : "provider_rejected";

function plain(v: Value): unknown {
  const [type, x] = Object.entries(v)[0] ?? [];
  switch (type) {
    case "nullValue": return null;
    case "integerValue": return Number.isSafeInteger(Number(x)) ? Number(x) : x; // int64 past 2^53 stays exact
    case "doubleValue": return Number(x);
    case "arrayValue": return (x.values ?? []).map(plain);
    case "mapValue": return decode(x.fields);
    default: return x; // boolean, string, timestamp, bytes (base64), reference, geoPoint {latitude, longitude}
  }
}
const decode = (fields: Record<string, Value> = {}) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, plain(v)]));

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.firebase;
  if (!conn?.projectId || !conn.accessToken) throw new Error("the firebase connection needs its projectId and accessToken fields");

  const base = (conn.apiBase ?? "https://firestore.googleapis.com").replace(/\/+$/, "");
  const doc = input.path.split("/").map(encodeURIComponent).join("/");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/v1/projects/${encodeURIComponent(conn.projectId)}/databases/(default)/documents/${doc}`, {
      headers: { authorization: `Bearer ${conn.accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("upstream_unavailable", `Firestore did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200 && body?.name) {
    return { path: input.path, data: decode(body.fields), createTime: body.createTime, updateTime: body.updateTime };
  }

  const said = body?.error ? `${body.error.status}: ${body.error.message}` : `HTTP ${res.status}`;
  const code = codeFor(res.status);
  if (code === "rate_limited") throw fail(code, `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  throw fail(code, said);
}
