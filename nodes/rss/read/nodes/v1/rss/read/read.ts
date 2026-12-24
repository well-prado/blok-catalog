// rss/read@1: the items of an RSS 2.0, RSS 1.0 (RDF) or Atom feed. Fetches only http(s) URLs whose host resolves to
// public addresses (no loopback, private, link-local or cloud metadata address: SSRF), at each redirect too, with a
// size cap and a timeout. Or parses XML given in `xml`, with no network. The XML is read with patterns, not a DTD-aware
// parser: no entity is ever expanded from a DTD (no XXE, no entity bombs). No connection; safe to share.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

type Input = { url?: string; xml?: string; baseUrl?: string; limit?: number; maxBytes?: number; timeoutMs?: number };
type Item = { title: string; link?: string; published?: string; summary: string; id?: string };
type Output = { url?: string; format: "rss" | "atom" | "rdf"; title: string; link?: string; items: Item[]; truncated: boolean };

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });
const MAX_REDIRECTS = 5;
const SUMMARY_CHARS = 500;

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
      const res = await fetch(url, { redirect: "manual", signal, headers: { accept, "user-agent": "blok-rss-read/1" } });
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

// ---- entities ----------------------------------------------------------------------------------------------------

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

// ---- the feed --------------------------------------------------------------------------------------------------

const esc = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The raw inside of the first <name> child, or undefined.
function child(xml: string, name: string): { attrs: string; inner: string } | undefined {
  const m = new RegExp(`<${esc(name)}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${esc(name)}\\s*>)`, "i").exec(xml);
  return m ? { attrs: m[1] ?? "", inner: m[2] ?? "" } : undefined;
}

const attr = (attrs: string, name: string) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(attrs);
  return m ? decodeEntities(m[1] ?? m[2] ?? "") : "";
};

// Element text: CDATA as is, else entities decoded.
const text = (inner: string | undefined) =>
  (inner ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+)|<[^>]*>/g, (_, cdata, plain) =>
    cdata !== undefined ? cdata : plain !== undefined ? decodeEntities(plain) : "",
  );

// Text that may hold HTML (a description, an Atom title of type html): tags out, entities decoded, spaces collapsed.
const plainText = (inner: string | undefined) =>
  decodeEntities(
    text(inner)
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<br\s*\/?>|<\/p>/gi, " ")
      .replace(/<\/?[a-zA-Z][^>]*>/g, ""),
  )
    .replace(/\s+/g, " ")
    .trim();

const cut = (s: string, n: number) => {
  if (s.length <= n) return s;
  const at = s.lastIndexOf(" ", n - 1);
  return `${s.slice(0, at > n / 2 ? at : n - 1)}…`;
};

const absolute = (href: string, base?: string) => {
  try {
    const u = new URL(href.trim(), base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : undefined;
  } catch {
    return undefined;
  }
};

const iso = (s: string | undefined) => {
  const t = s ? Date.parse(s.trim()) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
};

function atomLink(xml: string): string | undefined {
  let first: string | undefined;
  for (const m of xml.matchAll(/<link\b([^>]*)>/gi)) {
    const rel = attr(m[1]!, "rel") || "alternate";
    const href = attr(m[1]!, "href");
    if (!href) continue;
    if (rel === "alternate") return href;
    first ??= href;
  }
  return first;
}

function item(xml: string, atom: boolean, base?: string): Item {
  const out: Item = { title: plainText(child(xml, "title")?.inner), summary: "" };
  const link = atom
    ? atomLink(xml)
    : text(child(xml, "link")?.inner).trim() ||
      (() => {
        const g = child(xml, "guid");
        return g && !/ispermalink\s*=\s*["']false/i.test(g.attrs) ? text(g.inner).trim() : "";
      })();
  const abs = link ? absolute(link, base) : undefined;
  if (abs) out.link = abs;
  const date = atom
    ? text(child(xml, "published")?.inner) || text(child(xml, "updated")?.inner)
    : text(child(xml, "pubDate")?.inner) || text(child(xml, "dc:date")?.inner);
  const published = iso(date);
  if (published) out.published = published;
  const summary = atom
    ? child(xml, "summary")?.inner ?? child(xml, "content")?.inner
    : child(xml, "description")?.inner ?? child(xml, "content:encoded")?.inner;
  out.summary = cut(plainText(summary), SUMMARY_CHARS);
  const id = text(child(xml, atom ? "id" : "guid")?.inner).trim();
  if (id) out.id = id;
  return out;
}

export function parseFeed(xml: string, base: string | undefined, limit: number) {
  const body = xml.replace(/<!--[\s\S]*?-->/g, "");
  const format = /<feed\b[^>]*>/i.test(body) && !/<rss\b/i.test(body) ? "atom" : /<rdf:RDF\b/i.test(body) ? "rdf" : /<rss\b/i.test(body) ? "rss" : null;
  if (!format) throw fail("invalid_input", "not an RSS or Atom feed");
  const atom = format === "atom";
  const tag = atom ? "entry" : "item";
  const all = [...body.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}\\s*>`, "gi"))].map((m) => m[1]!);
  const firstItem = body.search(new RegExp(`<${tag}\\b`, "i"));
  const head = firstItem < 0 ? body : body.slice(0, firstItem);
  const feedLink = atom ? atomLink(head) : text(child(head, "link")?.inner).trim();
  const out = {
    format: format as "rss" | "atom" | "rdf",
    title: plainText(child(head, "title")?.inner),
    items: all.slice(0, limit).map((x) => item(x, atom, base)),
    truncated: all.length > limit,
  } as Omit<Output, "url">;
  const link = feedLink ? absolute(feedLink, base) : undefined;
  if (link) out.link = link;
  return out;
}

// ---- the node ---------------------------------------------------------------------------------------------------

export default async function execute(input: Input): Promise<Output> {
  const hasUrl = typeof input.url === "string" && input.url !== "";
  const hasXml = typeof input.xml === "string";
  if (hasUrl === hasXml) throw fail("invalid_input", "give either url or xml");
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const maxBytes = Math.min(Math.max(input.maxBytes ?? 2_000_000, 1024), 5_000_000);
  if (hasXml) {
    if (new TextEncoder().encode(input.xml!).length > maxBytes) throw fail("invalid_input", `xml is over ${maxBytes} bytes`);
    const base = input.baseUrl ? absolute(input.baseUrl) : undefined;
    return parseFeed(input.xml!, base, limit);
  }
  const timeoutMs = Math.min(Math.max(input.timeoutMs ?? 10_000, 1000), 20_000);
  const page = await fetchPage(input.url!, maxBytes, timeoutMs, "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5");
  if (page.truncated) throw fail("invalid_input", `the feed is over ${maxBytes} bytes: raise maxBytes`);
  return { url: page.url, ...parseFeed(decodeText(page.body, page.contentType), page.url, limit) };
}
