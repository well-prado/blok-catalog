// rss/listen@1: the source of a stream that runs a workflow for each new item of an RSS or Atom feed. It remembers the
// items it has seen, by guid or link, since a feed has no other place to go on from. No connection; safe to share.
import { createHash } from "node:crypto";
import { decodeText, fetchPage, parseFeed } from "./feed.ts";
import { poll, type PollCtx } from "./poll.ts";

type Input = { url: string; everySeconds?: number };
type State = { seen: string[] };

const REMEMBERED = 2000;
const ITEMS = 1000;
const MAX_BYTES = 5_000_000;
const TIMEOUT_MS = 20_000;
const ACCEPT = "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5";

// `check` is feed.ts's SSRF guard; only a test passes another, to reach a local server.
export default async function execute(input: Input, ctx: PollCtx, check?: (raw: string) => Promise<URL>): Promise<{ nextAt: number }> {
  const read = async () => {
    const page = await fetchPage(input.url, MAX_BYTES, TIMEOUT_MS, ACCEPT, typeof check === "function" ? check : undefined);
    if (page.truncated) throw Object.assign(new Error(`the feed is over ${MAX_BYTES} bytes`), { code: "invalid_input" });
    const { title, link, items } = parseFeed(decodeText(page.body, page.contentType), page.url, ITEMS);
    const print = (i: (typeof items)[number]) => createHash("sha256").update(i.id || i.link || `${i.title}\n${i.published ?? ""}`).digest("hex").slice(0, 32);
    return items.map((i) => ({ id: print(i), value: { ...i, feed: { title, ...(link ? { link } : {}) } } }));
  };
  const remember = (now: { id: string }[], before: string[]) => ({ seen: [...new Set([...now.map((i) => i.id), ...before])].slice(0, REMEMBERED) });
  return poll<State>(ctx, {
    of: ["rss", input.url],
    everySeconds: input.everySeconds ?? 900,
    start: async () => remember(await read(), []),
    look: async ({ seen }) => {
      const items = await read();
      const known = new Set(seen);
      return { messages: items.filter((i) => !known.has(i.id) && known.add(i.id)).reverse(), state: remember(items, seen) }; // feeds put the newest first
    },
  });
}
