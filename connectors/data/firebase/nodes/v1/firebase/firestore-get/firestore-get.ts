// firebase/firestore-get@1: reads one Cloud Firestore document (REST v1 documents.get, (default) database) and
// answers its fields as plain JSON. The project and access token come only from the step's `firebase` connection.
// It only reads, so it runs on every start.

type Input = { path: string };
type Ctx = { connections?: { firebase?: { projectId?: string; accessToken?: string; apiBase?: string } } };
type Output = { path: string; data: Record<string, unknown>; createTime: string; updateTime: string };
type Value = Record<string, any>;

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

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
    throw fail("firebase_unreachable", `Firestore did not answer (${e?.code ?? e?.name})`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200 && body?.name) {
    return { path: input.path, data: decode(body.fields), createTime: body.createTime, updateTime: body.updateTime };
  }

  const said = body?.error ? `${body.error.status}: ${body.error.message}` : `HTTP ${res.status}`;
  if (res.status === 404) throw fail("firebase_not_found", said);
  if (res.status === 429) throw fail("firebase_rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 400 && res.status < 500) throw fail("firebase_refused", said);
  throw fail("firebase_unreachable", said);
}
