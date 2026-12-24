// supabase/storage-upload@1: uploads a file to Supabase Storage (POST /storage/v1/object/<bucket>/<path>).
// The project URL and key come only from the step's `supabase` connection. Storage takes no idempotency key, but a
// path holds one object: with upsert a replayed step overwrites it with the same bytes; without it, a replayed step
// (ctx.stepStarts > 1) that finds the object already there answers maybe_uploaded, since its first try may have landed.

type Input = {
  bucket: string;
  path: string;
  content: string;
  encoding?: "text" | "base64";
  contentType?: string;
  upsert?: boolean;
};
type Ctx = { stepStarts?: number | null; connections?: { supabase?: { url?: string; serviceKey?: string } } };
type Output = { status: "uploaded" | "maybe_uploaded"; bucket: string; path: string; id?: string };

const TIMEOUT_MS = 30_000;
const BASE64 = /^[A-Za-z0-9+/_-]*={0,2}$/; // base64 or base64url, whitespace removed

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// A refused request's HTTP status as the catalog's common code (STANDARD.md).
const refusedCode = (status: number) =>
  status === 400 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 403 ? "forbidden"
  : status === 404 ? "not_found"
  : status === 409 || status === 412 ? "conflict"
  : "provider_rejected";

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.supabase;
  if (!conn?.url || !conn.serviceKey) throw new Error("the supabase connection needs its url and serviceKey fields");
  const base64 = input.encoding === "base64";
  const packed = base64 ? input.content.replace(/\s+/g, "") : "";
  if (base64 && (!BASE64.test(packed) || packed.length % 4 === 1))
    throw fail("invalid_input", "content is not base64; nothing was uploaded");

  const { bucket, path } = input;
  const target = `${encodeURIComponent(bucket)}/${path.split("/").map(encodeURIComponent).join("/")}`;
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${conn.url.replace(/\/+$/, "")}/storage/v1/object/${target}`, {
      method: "POST",
      headers: {
        apikey: conn.serviceKey,
        authorization: `Bearer ${conn.serviceKey}`,
        "content-type": input.contentType ?? (base64 ? "application/octet-stream" : "text/plain;charset=UTF-8"),
        "x-upsert": String(input.upsert === true),
      },
      body: base64 ? new Uint8Array(Buffer.from(packed, "base64")) : input.content,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("upstream_unavailable", `Supabase did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); the file may have been uploaded`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200) return typeof body?.Id === "string" ? { status: "uploaded", bucket, path, id: body.Id } : { status: "uploaded", bucket, path };

  // Storage answers most failures with HTTP 400 and the real status in the body's statusCode.
  const status = res.status === 400 && /^\d{3}$/.test(String(body?.statusCode)) ? Number(body.statusCode) : res.status;
  if (status === 409 && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_uploaded", bucket, path };
  const said = body?.message ?? body?.error ?? `HTTP ${status}`;
  if (status === 404) throw fail("not_found", said);
  if (status === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (status < 500) throw fail(refusedCode(status), said);
  throw fail("upstream_unavailable", `${said}; the file may have been uploaded`);
}
