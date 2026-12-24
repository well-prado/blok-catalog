// gotenberg/html-to-pdf@1: renders an HTML page to PDF with a self-hosted Gotenberg (Chromium), POST
// /forms/chromium/convert/html as multipart: index.html, optional header.html/footer.html and assets it links to.
// The url (and an optional basic-auth credential) comes only from the step's `gotenberg` connection. The conversion
// changes nothing outside its answer, so a retry after a timeout cannot act twice.

type Length = string | number;
type Asset = { filename: string; contentBase64: string; contentType?: string };
type Input = {
  html: string;
  headerHtml?: string;
  footerHtml?: string;
  assets?: Asset[];
  paper?: "A3" | "A4" | "A5" | "Letter" | "Legal" | "Tabloid";
  paperWidth?: Length;
  paperHeight?: Length;
  marginTop?: Length;
  marginBottom?: Length;
  marginLeft?: Length;
  marginRight?: Length;
  landscape?: boolean;
  printBackground?: boolean;
  preferCssPageSize?: boolean;
  scale?: number;
  pageRanges?: string;
  waitDelay?: string;
  emulatedMediaType?: "print" | "screen";
};
type Conn = { url?: string; username?: string; password?: string };
type Ctx = { stepKey?: string | null; connections?: { gotenberg?: Conn } };
type Output = { contentBase64: string; size: number; pageCount?: number; trace?: string };

const TIMEOUT_MS = 60_000;
const MAX_BYTES = 5 * 1024 * 1024;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
// Paper sizes in inches, as Gotenberg takes them.
const PAPER: Record<NonNullable<Input["paper"]>, [number, number]> = {
  A3: [11.7, 16.54],
  A4: [8.27, 11.7],
  A5: [5.83, 8.27],
  Letter: [8.5, 11],
  Legal: [8.5, 14],
  Tabloid: [11, 17],
};
const OPTIONS = ["marginTop", "marginBottom", "marginLeft", "marginRight", "landscape", "printBackground", "preferCssPageSize", "scale", "waitDelay", "emulatedMediaType"] as const;
const RESERVED = new Set(["index.html", "header.html", "footer.html"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

function form(input: Input): FormData {
  const f = new FormData();
  const html = (name: string, body: string) => f.append("files", new Blob([body], { type: "text/html" }), name);
  html("index.html", input.html);
  if (input.headerHtml !== undefined) html("header.html", input.headerHtml);
  if (input.footerHtml !== undefined) html("footer.html", input.footerHtml);
  for (const a of input.assets ?? []) {
    if (RESERVED.has(a.filename) || /[\\/]/.test(a.filename)) throw fail("invalid_input", `asset filename "${a.filename}" is taken or has a path`);
    const clean = a.contentBase64.replace(/^data:[^,]*;base64,/, "").replace(/\s+/g, "");
    if (!BASE64.test(clean)) throw fail("invalid_input", `asset ${a.filename}: contentBase64 must be base64`);
    f.append("files", new Blob([Buffer.from(clean, "base64")], { type: a.contentType ?? "application/octet-stream" }), a.filename);
  }
  const [w, h] = input.paper ? PAPER[input.paper] : [undefined, undefined];
  const width = input.paperWidth ?? w;
  const height = input.paperHeight ?? h;
  if (width !== undefined) f.append("paperWidth", String(width));
  if (height !== undefined) f.append("paperHeight", String(height));
  for (const k of OPTIONS) if (input[k] !== undefined) f.append(k, String(input[k]));
  if (input.pageRanges !== undefined) f.append("nativePageRanges", input.pageRanges);
  return f;
}

function failure(status: number, body: string) {
  const said = `HTTP ${status}: ${body.trim().slice(0, 300) || "no message"}`;
  if (status === 429) return fail("rate_limited", said);
  if (status === 401) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  if (status === 404) return fail("not_found", `${said} (is the Chromium module on, and the url Gotenberg's root?)`);
  if (status === 409) return fail("conflict", said);
  if (status >= 400 && status < 500) return fail("invalid_input", said);
  return fail("upstream_unavailable", said);
}

// Pages of the PDF Chromium wrote: the page tree's /Count when it can be read, else nothing.
function pageCount(pdf: Uint8Array): number | undefined {
  const text = Buffer.from(pdf).toString("latin1");
  const counts = [...text.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/g)].map((m) => Number(m[1] ?? m[2]));
  return counts.length ? Math.max(...counts) : undefined;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.gotenberg;
  if (!conn?.url) throw fail("unauthorized", "the gotenberg connection has no url field");
  const body = form(input);
  const headers: Record<string, string> = {};
  if (conn.username !== undefined || conn.password !== undefined)
    headers.authorization = `Basic ${Buffer.from(`${conn.username ?? ""}:${conn.password ?? ""}`).toString("base64")}`;
  if (ctx.stepKey) headers["gotenberg-trace"] = ctx.stepKey; // Gotenberg logs it: the step's run is easy to find

  const url = `${conn.url.replace(/\/+$/, "")}/forms/chromium/convert/html`;
  let res: Response;
  let bytes: Uint8Array;
  try {
    res = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e: any) {
    // Never the error's own message: it may carry the url, and a url may carry a credential.
    if (e?.name === "TimeoutError") throw fail("timeout", `Gotenberg did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `Gotenberg did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  if (!res.ok) throw failure(res.status, Buffer.from(bytes).toString("utf8"));
  if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-")
    throw fail("upstream_unavailable", `Gotenberg answered ${res.headers.get("content-type") ?? "something"} that is not a PDF`);
  if (bytes.length > MAX_BYTES) throw fail("gotenberg_too_large", `the PDF has ${bytes.length} bytes, over 5 MB: render fewer pages (pageRanges)`);
  const out: Output = { contentBase64: Buffer.from(bytes).toString("base64"), size: bytes.length };
  const pages = pageCount(bytes);
  if (pages !== undefined) out.pageCount = pages;
  const trace = res.headers.get("gotenberg-trace");
  if (trace) out.trace = trace;
  return out;
}
