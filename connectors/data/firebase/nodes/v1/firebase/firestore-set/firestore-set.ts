// firebase/firestore-set@1: writes one Cloud Firestore document (REST v1 documents.patch, (default) database),
// creating it when missing. Without merge it replaces the document; with merge an updateMask names every leaf of data,
// so only those fields change. The project and access token come only from the step's `firebase` connection.
// Writing the same data again leaves the same document, so it runs on every start of its step.

type Input = { path: string; data: Record<string, unknown>; merge?: boolean };
type Ctx = { connections?: { firebase?: { projectId?: string; accessToken?: string; apiBase?: string } } };
type Output = { path: string; createTime: string; updateTime: string };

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
  : status === 409 || status === 412 ? "conflict"
  : status === 429 ? "rate_limited"
  : status >= 500 ? "upstream_unavailable"
  : "provider_rejected";

function value(x: unknown): object {
  if (x === null || x === undefined) return { nullValue: null };
  if (typeof x === "boolean") return { booleanValue: x };
  if (typeof x === "number") return Number.isSafeInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (typeof x === "string") return { stringValue: x };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(value) } };
  return { mapValue: { fields: encode(x as Record<string, unknown>) } };
}
const encode = (data: Record<string, unknown>) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, value(v)]));

// A field path segment: bare when it is an identifier, else in backticks with ` and \ escaped.
const quote = (k: string) => (/^[A-Za-z_][A-Za-z_0-9]*$/.test(k) ? k : `\`${k.replace(/[`\\]/g, "\\$&")}\``);
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const leaves = (data: Record<string, unknown>, prefix = ""): string[] =>
  Object.entries(data).flatMap(([k, v]) =>
    isMap(v) && Object.keys(v).length ? leaves(v, `${prefix}${quote(k)}.`) : [`${prefix}${quote(k)}`],
  );

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.firebase;
  if (!conn?.projectId || !conn.accessToken) throw new Error("the firebase connection needs its projectId and accessToken fields");
  const query = new URLSearchParams();
  if (input.merge) for (const p of leaves(input.data)) query.append("updateMask.fieldPaths", p);
  // A patch with no mask replaces the whole document: never let an empty merge empty it.
  if (input.merge && !query.size) throw fail("invalid_input", "merge needs at least one field in data; nothing was written");

  const base = (conn.apiBase ?? "https://firestore.googleapis.com").replace(/\/+$/, "");
  const doc = input.path.split("/").map(encodeURIComponent).join("/");
  let res: Response;
  let text: string;
  try {
    res = await fetch(
      `${base}/v1/projects/${encodeURIComponent(conn.projectId)}/databases/(default)/documents/${doc}${query.size ? `?${query}` : ""}`,
      {
        method: "PATCH",
        headers: { authorization: `Bearer ${conn.accessToken}`, "content-type": "application/json" },
        body: JSON.stringify({ fields: encode(input.data) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    text = await res.text();
  } catch (e: any) {
    throw fail("upstream_unavailable", `Firestore did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); the write may have landed`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200 && body?.name) return { path: input.path, createTime: body.createTime, updateTime: body.updateTime };

  const said = body?.error ? `${body.error.status}: ${body.error.message}` : `HTTP ${res.status}`;
  const code = codeFor(res.status);
  if (code === "rate_limited") throw fail(code, `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  throw fail(code, code === "upstream_unavailable" ? `${said}; the write may have landed` : said);
}
