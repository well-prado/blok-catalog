// azure-vision/ocr@1: the text in an image with Image Analysis 4.0's synchronous "read" feature (one request, the answer
// in it; no polling as with Read 3.2). The key travels only in the Ocp-Apim-Subscription-Key header.

type Input = { contentBase64?: string; url?: string };
type Ctx = { connections?: { azureVision?: { endpoint?: string; key?: string; apiBase?: string } } };
type Point = { x: number; y: number };
type Line = { text: string; polygon: Point[]; confidence?: number };
type Output = { text: string; lines: Line[]; width?: number; height?: number; modelVersion?: string };

const TIMEOUT_MS = 30_000;
const MAX_BYTES = 5 * 1024 * 1024;
export const QUERY = "features=read&api-version=2024-02-01";
// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function request(input: Input): { headers: Record<string, string>; body: Uint8Array<ArrayBuffer> | string } {
  const hasBytes = typeof input.contentBase64 === "string" && input.contentBase64 !== "";
  const hasUrl = typeof input.url === "string" && input.url !== "";
  if (hasBytes === hasUrl) throw fail("invalid_input", "give either contentBase64 or url");
  if (hasUrl) {
    let u: URL;
    try {
      u = new URL(input.url!);
    } catch {
      throw fail("invalid_input", "url is not a URL");
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") throw fail("invalid_input", "url must be http or https");
    return { headers: { "content-type": "application/json" }, body: JSON.stringify({ url: u.href }) };
  }
  const b64 = input.contentBase64!.replace(/^data:[^,]*;base64,/i, "").replace(/\s+/g, "");
  if (!b64 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 === 1) throw fail("invalid_input", "contentBase64 is not base64");
  const bytes = new Uint8Array(Buffer.from(b64, "base64"));
  if (bytes.length > MAX_BYTES) throw fail("invalid_input", "the image is over 5 MB");
  return { headers: { "content-type": "application/octet-stream" }, body: bytes };
}

const point = (p: any): Point => ({ x: Number(p?.x ?? 0), y: Number(p?.y ?? 0) });

export function answer(body: any): Output {
  const lines: Line[] = [];
  for (const block of body?.readResult?.blocks ?? [])
    for (const l of block?.lines ?? []) {
      const line: Line = { text: String(l?.text ?? ""), polygon: (l?.boundingPolygon ?? []).map(point) };
      const c = (l?.words ?? []).map((w: any) => w?.confidence).filter((x: unknown) => typeof x === "number");
      if (c.length) line.confidence = Math.round((c.reduce((a: number, b: number) => a + b, 0) / c.length) * 1000) / 1000;
      lines.push(line);
    }
  const out: Output = { text: lines.map((l) => l.text).join("\n"), lines };
  if (Number.isInteger(body?.metadata?.width)) out.width = body.metadata.width;
  if (Number.isInteger(body?.metadata?.height)) out.height = body.metadata.height;
  if (typeof body?.modelVersion === "string") out.modelVersion = body.modelVersion;
  return out;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.azureVision;
  if (!conn?.key || !(conn.apiBase ?? conn.endpoint)) throw new Error("the azureVision connection needs endpoint and key");
  const { headers, body } = request(input);
  const base = (conn.apiBase ?? conn.endpoint)!.replace(/\/+$/, "");

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/computervision/imageanalysis:analyze?${QUERY}`, {
      method: "POST",
      headers: { ...headers, "ocp-apim-subscription-key": conn.key },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Azure AI Vision did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `Azure AI Vision could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
  }
  let r: any = null;
  try {
    r = JSON.parse(text);
  } catch {}
  if (res.status === 200 && r?.readResult) return answer(r);
  if (res.status === 200) return answer({ ...r, readResult: { blocks: [] } });

  const err = r?.error ?? {};
  const inner = err.innererror?.code ? ` (${err.innererror.code})` : "";
  const said = `${typeof err.message === "string" && err.message ? err.message : `HTTP ${res.status}`}${inner}`.split(conn.key).join("***");
  if (res.status === 401) throw fail("unauthorized", `Azure refused the key: ${said}`);
  if (res.status === 403 && /quota/i.test(said)) throw fail("quota_exceeded", said);
  if (res.status === 403) throw fail("forbidden", said);
  if (res.status === 404) throw fail("not_found", `${said}: check the endpoint`);
  if (res.status === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 400 && res.status < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said} (HTTP ${res.status})`);
}
