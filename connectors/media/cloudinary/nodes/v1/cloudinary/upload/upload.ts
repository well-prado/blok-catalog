// cloudinary/upload@1: a signed upload of an image (POST /v1_1/{cloud}/image/upload). Cloudinary takes no idempotency
// key, so the node makes the upload idempotent itself: the public id is derived from ctx.stepKey when none is given and
// overwrite is false, so a step that runs again finds its own image and Cloudinary answers it with existing: true.
// The API secret only signs: it is never sent, and never in an error.
import { createHash } from "node:crypto";

type Input = {
  contentBase64: string;
  mimeType?: string;
  publicId?: string;
  folder?: string;
  tags?: string[];
  transformation?: string;
};
type Ctx = {
  stepKey?: string | null;
  connections?: { cloudinary?: { cloudName?: string; apiKey?: string; apiSecret?: string; apiBase?: string } };
};
type Output = {
  status: "uploaded" | "existing";
  publicId: string;
  url: string;
  version?: number;
  format?: string;
  width?: number;
  height?: number;
  bytes?: number;
  assetId?: string;
};

const TIMEOUT_MS = 60_000; // an upload of a few MB, and an incoming transformation, take a while
const MAX_BYTES = 5 * 1024 * 1024;
// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function dataUri(input: Input): string {
  const m = /^data:([^;,]+);base64,(.*)$/is.exec(input.contentBase64.trim());
  const b64 = (m ? m[2]! : input.contentBase64).replace(/\s+/g, "");
  if (!b64 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 === 1) throw fail("invalid_input", "contentBase64 is not base64");
  const bytes = Buffer.from(b64, "base64");
  if (bytes.length > MAX_BYTES) throw fail("invalid_input", "the image is over 5 MB");
  const s = bytes.toString("latin1", 0, 16);
  const sniffed = s.startsWith("\x89PNG")
    ? "image/png"
    : s.startsWith("\xff\xd8\xff")
      ? "image/jpeg"
      : s.startsWith("GIF8")
        ? "image/gif"
        : s.startsWith("RIFF") && s.slice(8, 12) === "WEBP"
          ? "image/webp"
          : s.slice(4, 8) === "ftyp" && s.slice(8, 12).startsWith("avi")
            ? "image/avif"
            : null;
  const mime = input.mimeType ?? sniffed ?? (m ? m[1]! : null);
  if (!mime) throw fail("invalid_input", "not a PNG, JPEG, GIF, WebP or AVIF image: give mimeType");
  return `data:${mime};base64,${b64}`;
}

// A public id from the step: the same on every retry and replay of it.
export const stepPublicId = (stepKey: string) => `blok-${createHash("sha256").update(stepKey).digest("hex").slice(0, 32)}`;

// Cloudinary's signature: the signed parameters sorted by name as k=v joined by &, the API secret appended, SHA-1.
export function sign(params: Record<string, string>, apiSecret: string): string {
  const text = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1").update(text + apiSecret).digest("hex");
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.cloudinary;
  if (!conn?.cloudName || !conn.apiKey || !conn.apiSecret) throw new Error("the cloudinary connection needs cloudName, apiKey and apiSecret");
  const file = dataUri(input);
  const params: Record<string, string> = { overwrite: "false", timestamp: String(Math.floor(Date.now() / 1000)) };
  const publicId = input.publicId ?? (ctx.stepKey ? stepPublicId(ctx.stepKey) : undefined);
  if (publicId) params.public_id = publicId;
  if (input.folder) params.folder = input.folder;
  if (input.tags?.length) params.tags = input.tags.join(",");
  if (input.transformation) params.transformation = input.transformation;
  const body = new URLSearchParams({ ...params, signature: sign(params, conn.apiSecret), api_key: conn.apiKey, file });
  const base = (conn.apiBase ?? "https://api.cloudinary.com").replace(/\/+$/, "");

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/v1_1/${encodeURIComponent(conn.cloudName)}/image/upload`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    const again = publicId ? "retrying finds the image if it was stored" : "the image may have been stored";
    if (e?.name === "TimeoutError") throw fail("timeout", `Cloudinary did not answer in ${TIMEOUT_MS / 1000} s; ${again}`);
    throw fail("upstream_unavailable", `Cloudinary could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"}); ${again}`);
  }
  let r: any = null;
  try {
    r = JSON.parse(text);
  } catch {}
  if (res.status === 200 && typeof r?.public_id === "string") {
    const out: Output = { status: r.existing ? "existing" : "uploaded", publicId: r.public_id, url: String(r.secure_url ?? r.url ?? "") };
    for (const [k, from] of [["version", "version"], ["width", "width"], ["height", "height"], ["bytes", "bytes"]] as const)
      if (Number.isInteger(r[from])) out[k] = r[from];
    if (typeof r.format === "string") out.format = r.format;
    if (typeof r.asset_id === "string") out.assetId = r.asset_id;
    return out;
  }
  const said = (typeof r?.error?.message === "string" && r.error.message ? r.error.message : `HTTP ${res.status}`).split(conn.apiSecret).join("***");
  if (res.status === 401) throw fail("unauthorized", `Cloudinary refused the credentials: ${said}`);
  if (res.status === 403) throw fail("forbidden", said);
  if (res.status === 404) throw fail("not_found", said);
  if (res.status === 420 || res.status === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 400 && res.status < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said} (HTTP ${res.status})`);
}
