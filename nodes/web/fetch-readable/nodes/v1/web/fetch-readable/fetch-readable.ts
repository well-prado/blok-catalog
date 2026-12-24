// web/fetch-readable@1: a web page's title and main content as Markdown. Fetches only http(s) URLs whose host resolves
// to public addresses (no loopback, private, link-local or cloud metadata address: SSRF), at each redirect too, with a
// size cap and a timeout. Or converts HTML given in `html`, with no network at all. No connection; safe to share.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

type Input = { url?: string; html?: string; baseUrl?: string; maxBytes?: number; timeoutMs?: number };
type Output = { url?: string; title: string; markdown: string; contentType: string; bytes: number; truncated: boolean };

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });
const MAX_REDIRECTS = 5;

// ---- SSRF guard -------------------------------------------------------------------------------------------------

const v4 = (ip: string) => ip.split(".").map(Number);
function blockedV4(ip: string): boolean {
  const [a, b, c] = v4(ip) as [number, number, number, number];
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 || // this network, private, loopback, multicast and reserved
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, cloud metadata (169.254.169.254)
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) // benchmarking
  );
}
function groups(ip: string): number[] {
  let s = ip.toLowerCase().split("%")[0]!;
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) {
    const [a, b, c, d] = v4(dotted[1]!) as [number, number, number, number];
    s = s.slice(0, -dotted[1]!.length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = s.includes("::") ? s.split("::") : [s, undefined];
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const fill = tail === undefined ? [] : Array(8 - h.length - t.length).fill("0");
  return [...h, ...fill, ...t].map((g) => parseInt(g || "0", 16));
}
function blockedV6(ip: string): boolean {
  const g = groups(ip);
  if (g.slice(0, 7).every((x) => x === 0) && g[7]! <= 1) return true; // :: and ::1
  const embedded = `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`;
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return blockedV4(embedded); // ::ffff:a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return blockedV4(embedded); // NAT64
  return (g[0]! & 0xfe00) === 0xfc00 || (g[0]! & 0xffc0) === 0xfe80 || (g[0]! & 0xff00) === 0xff00; // ULA, link-local, multicast
}
export const blockedAddress = (ip: string) => (isIP(ip) === 4 ? blockedV4(ip) : blockedV6(ip));

export async function guard(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw fail("invalid_input", "url is not a URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw fail("invalid_input", `only http and https URLs, not ${url.protocol}`);
  if (url.username || url.password) throw fail("invalid_input", "a URL with a user name or password is refused");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: string[];
  if (isIP(host)) addresses = [host];
  else {
    try {
      addresses = (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
    } catch (e: any) {
      throw fail("upstream_unavailable", `${host} could not be resolved (${e?.code ?? "DNS error"})`);
    }
  }
  if (!addresses.length || addresses.some(blockedAddress))
    throw fail("invalid_input", `${host} is a loopback, private, link-local or metadata address: refused`);
  return url;
}

// ---- fetching ---------------------------------------------------------------------------------------------------

// `check` is the SSRF guard; only a test passes another, to reach a local server.
export async function fetchPage(raw: string, maxBytes: number, timeoutMs: number, accept: string, check = guard) {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = await check(raw);
  try {
    for (let hop = 0; ; hop++) {
      const res = await fetch(url, { redirect: "manual", signal, headers: { accept, "user-agent": "blok-fetch-readable/1" } });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        await res.body?.cancel();
        if (hop >= MAX_REDIRECTS) throw fail("provider_rejected", `more than ${MAX_REDIRECTS} redirects`);
        url = await check(new URL(res.headers.get("location")!, url).href);
        continue;
      }
      if (res.status === 401 || res.status === 403) throw fail("forbidden", `${url.host} answered HTTP ${res.status}`);
      if (res.status === 404 || res.status === 410) throw fail("not_found", `${url.host} answered HTTP ${res.status}`);
      if (res.status === 429) throw fail("rate_limited", `${url.host} answered HTTP 429 (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
      if (res.status >= 400 && res.status < 500) throw fail("provider_rejected", `${url.host} answered HTTP ${res.status}`);
      if (res.status >= 500 || !res.ok) throw fail("upstream_unavailable", `${url.host} answered HTTP ${res.status}`);
      const chunks: Uint8Array[] = [];
      let size = 0;
      let truncated = false;
      const reader = res.body?.getReader();
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        const room = maxBytes - size;
        chunks.push(value.length > room ? value.subarray(0, room) : value);
        size += Math.min(value.length, room);
        if (value.length >= room) {
          truncated = value.length > room || !(await reader.read().then((r) => r.done));
          await reader.cancel().catch(() => {});
          break;
        }
      }
      const body = new Uint8Array(size);
      let at = 0;
      for (const c of chunks) {
        body.set(c, at);
        at += c.length;
      }
      return { url: url.href, contentType: res.headers.get("content-type") ?? "", body, truncated };
    }
  } catch (e: any) {
    if (e?.code && typeof e.code === "string" && /^[a-z_]+$/.test(e.code)) throw e;
    if (e?.name === "TimeoutError" || signal.aborted) throw fail("timeout", `no answer in ${timeoutMs / 1000} s`);
    throw fail("upstream_unavailable", `${url.host} could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
  }
}

export function decodeText(body: Uint8Array, contentType: string): string {
  const head = new TextDecoder("latin1").decode(body.subarray(0, 2048));
  const label = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(label).decode(body);
  } catch {
    return new TextDecoder("utf-8").decode(body);
  }
}

// ---- HTML to Markdown -------------------------------------------------------------------------------------------

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", laquo: "«",
  raquo: "»", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", copy: "©", reg: "®", trade: "™", middot: "·",
  bull: "•", deg: "°", euro: "€", pound: "£", times: "×", szlig: "ß", aelig: "æ", oslash: "ø",
};
const MARKS: Record<string, string> = { acute: "\u0301", grave: "\u0300", circ: "\u0302", tilde: "\u0303", uml: "\u0308", cedil: "\u0327", ring: "\u030a" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    if (NAMED[e] ?? NAMED[e.toLowerCase()]) return NAMED[e] ?? NAMED[e.toLowerCase()]!;
    const m = /^([a-z])(acute|grave|circ|tilde|uml|cedil|ring)$/i.exec(e);
    return m ? (m[1]! + MARKS[m[2]!.toLowerCase()]!).normalize("NFC") : all;
  });
}

const DROP = ["script", "style", "noscript", "template", "svg", "iframe", "object", "canvas", "nav", "footer", "aside", "form", "button", "select", "textarea", "dialog", "head"];
const BLOCK = new Set(["p", "div", "section", "article", "main", "header", "figure", "figcaption", "table", "thead", "tbody", "dl", "dt", "dd", "address", "details", "summary"]);

// The first <tag> element, from its open tag to its matching close.
function element(html: string, test: RegExp, tag: string): string | null {
  const open = test.exec(html);
  if (!open) return null;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = open.index + open[0].length;
  let depth = 1;
  for (let m; (m = re.exec(html)); ) {
    depth += m[1] ? -1 : 1;
    if (!depth) return html.slice(open.index + open[0].length, m.index);
  }
  return html.slice(open.index + open[0].length);
}

export function mainContent(html: string): string {
  let h = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  for (const t of DROP) h = h.replace(new RegExp(`<${t}\\b[^>]*>[\\s\\S]*?</${t}\\s*>`, "gi"), " ");
  return (
    element(h, /<article\b[^>]*>/i, "article") ??
    element(h, /<main\b[^>]*>/i, "main") ??
    element(h, /<div\b[^>]*\brole=["']?main\b[^>]*>/i, "div") ??
    element(h, /<body\b[^>]*>/i, "body") ??
    h
  );
}

export function title(html: string): string {
  const og = /<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']*)["']/i.exec(html) ?? /<meta[^>]+content=["']([^"']*)["'][^>]*property=["']og:title["']/i.exec(html);
  const t = og?.[1] ?? /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? "";
  return decodeEntities(t.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

const attr = (attrs: string, name: string) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(attrs);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? "") : "";
};
const absolute = (href: string, base?: string) => {
  try {
    const u = new URL(href, base);
    return u.protocol === "http:" || u.protocol === "https:" || u.protocol === "mailto:" ? u.href : "";
  } catch {
    return "";
  }
};

export function htmlToMarkdown(html: string, baseUrl?: string): string {
  let out = "";
  let quote = 0;
  let pre = 0;
  const lists: { ordered: boolean; n: number }[] = [];
  const links: string[] = [];
  const nl = (n = 1) => {
    for (let i = 0; i < n; i++) out += "\n" + "> ".repeat(quote);
  };
  const block = () => nl(2);
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([^<]+)|</g;
  for (let m; (m = re.exec(html)); ) {
    if (m[4] !== undefined || m[0] === "<") {
      const text = decodeEntities(m[4] ?? "<");
      if (pre) out += text.replace(/\n/g, "\n" + "> ".repeat(quote));
      else out += text.replace(/\s+/g, " ").replace(/([*_`\[\]])/g, "\\$1");
      continue;
    }
    const close = m[1] === "/";
    const tag = m[2]!.toLowerCase();
    const attrs = m[3] ?? "";
    const h = /^h([1-6])$/.exec(tag);
    if (h) {
      block();
      if (!close) out += "#".repeat(Number(h[1])) + " ";
    } else if (BLOCK.has(tag)) block();
    else if (tag === "br") nl();
    else if (tag === "hr") {
      block();
      out += "---";
      block();
    } else if (tag === "ul" || tag === "ol") {
      if (close) lists.pop();
      else lists.push({ ordered: tag === "ol", n: 0 });
      if (!lists.length || (!close && lists.length === 1)) block(); // a nested list goes on under its item
    } else if (tag === "li" && !close) {
      const l = lists[lists.length - 1];
      nl();
      out += "  ".repeat(Math.max(0, lists.length - 1)) + (l?.ordered ? `${++l.n}. ` : "- ");
    } else if (tag === "tr") nl();
    else if ((tag === "td" || tag === "th") && close) out += " | ";
    else if (tag === "blockquote") {
      if (!close) block();
      quote = close ? Math.max(0, quote - 1) : quote + 1;
      block();
    } else if (tag === "pre") {
      if (close) {
        pre = Math.max(0, pre - 1);
        out = out.replace(/\n(?:> )*$/, "");
        nl();
        out += "```";
        block();
      } else {
        block();
        out += "```";
        pre++;
        nl();
      }
    } else if (tag === "code" && !pre) out += "`";
    else if (tag === "strong" || tag === "b") out += "**";
    else if (tag === "em" || tag === "i") out += "_";
    else if (tag === "a") {
      if (!close) {
        const href = absolute(attr(attrs, "href"), baseUrl);
        links.push(href);
        if (href) out += "[";
      } else {
        const href = links.pop();
        if (href) out += `](${href})`;
      }
    } else if (tag === "img" && !close) {
      const src = absolute(attr(attrs, "src"), baseUrl);
      if (src) out += `![${attr(attrs, "alt").replace(/[\[\]]/g, "")}](${src})`;
    }
  }
  return tidy(out);
}

const depth = (line: string) => (/^(?:> ?)*/.exec(line)![0].match(/>/g) ?? []).length;
const isBlank = (line: string) => /^(?:>\s*)*$/.test(line);

// Line by line: outside code, spaces trimmed and empty links or emphasis dropped; at most one blank line, kept as ">"
// when both of its neighbours are quoted.
function tidy(md: string): string {
  const lines: string[] = [];
  let code = false;
  for (const raw of md.split("\n")) {
    const prefix = /^(?:> )*/.exec(raw)![0];
    let rest = raw.slice(prefix.length);
    const fence = rest.trim() === "```";
    if (!code && !fence) {
      const indent = /^( *)(?:- |\d+\. )/.exec(rest)?.[1] ?? ""; // a nested list item keeps its indent
      rest = indent + rest.replace(/\[\s*\]\([^)]*\)/g, "").replace(/\*\*\s*\*\*/g, "").replace(/(^|\s)__(?=\s|$)/g, "$1").trim();
    }
    if (fence) {
      code = !code;
      rest = "```";
    }
    lines.push((prefix + rest).replace(/\s+$/, ""));
  }
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (!isBlank(l)) {
      out.push(l);
      continue;
    }
    if (!out.length || isBlank(out[out.length - 1]!)) continue;
    const next = lines.slice(i + 1).find((x) => !isBlank(x));
    if (next === undefined) continue;
    out.push(Array(Math.min(depth(out[out.length - 1]!), depth(next))).fill(">").join(" "));
  }
  return out.join("\n").trim();
}

export function readable(html: string, baseUrl?: string): { title: string; markdown: string } {
  return { title: title(html), markdown: htmlToMarkdown(mainContent(html), baseUrl) };
}

// ---- the node ---------------------------------------------------------------------------------------------------

export default async function execute(input: Input): Promise<Output> {
  const hasUrl = typeof input.url === "string" && input.url !== "";
  const hasHtml = typeof input.html === "string";
  if (hasUrl === hasHtml) throw fail("invalid_input", "give either url or html");
  const maxBytes = Math.min(Math.max(input.maxBytes ?? 2_000_000, 1024), 5_000_000);
  if (hasHtml) {
    const bytes = new TextEncoder().encode(input.html!).length;
    if (bytes > maxBytes) throw fail("invalid_input", `html is over ${maxBytes} bytes`);
    const base = input.baseUrl ? absolute(input.baseUrl) || undefined : undefined;
    return { ...readable(input.html!, base), contentType: "text/html", bytes, truncated: false };
  }
  const timeoutMs = Math.min(Math.max(input.timeoutMs ?? 10_000, 1000), 20_000);
  const page = await fetchPage(input.url!, maxBytes, timeoutMs, "text/html,application/xhtml+xml;q=0.9,text/plain;q=0.5");
  const type = page.contentType.split(";")[0]!.trim().toLowerCase();
  const text = decodeText(page.body, page.contentType);
  const common = { url: page.url, contentType: type, bytes: page.body.length, truncated: page.truncated };
  if (type === "text/plain") return { ...common, title: "", markdown: text.trim() };
  if (type && type !== "text/html" && type !== "application/xhtml+xml") throw fail("invalid_input", `not an HTML page (${type})`);
  return { ...common, ...readable(text, page.url) };
}
