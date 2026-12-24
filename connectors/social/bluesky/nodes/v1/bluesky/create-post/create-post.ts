// bluesky/create-post@1: Publishes a post, or a reply, with images or a link's card.
// Bluesky takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx, session, parts, webUrl } from "../lib/client.ts";

type Input = {
  text: string;
  images?: { contentBase64: string; alt: string; contentType?: string }[];
  link?: { url: string; title: string; description?: string };
  replyTo?: string;
  langs?: string[];
  createdAt?: string;
};
type Output = { status: "sent" | "maybe_sent"; uri?: string; cid?: string; url?: string };

type Facet = { index: { byteStart: number; byteEnd: number }; features: Record<string, string>[] };
const NAME = "[a-z0-9](?:[a-z0-9-]*[a-z0-9])?";
const MENTION = new RegExp(`(^|[\\s(])@(${NAME}(?:\\.${NAME})+)`, "gi");

// What to make clickable, by byte and not by character, as the protocol counts.
async function facetsOf(ctx: Ctx, text: string) {
  const facets: Facet[] = [];
  const add = (from: number, what: string, feature: Record<string, string>) => {
    const byteStart = Buffer.byteLength(text.slice(0, from));
    facets.push({ index: { byteStart, byteEnd: byteStart + Buffer.byteLength(what) }, features: [feature] });
  };
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]*[^\s<>"'.,;:!?)\]]/g)) add(m.index, m[0], { $type: "app.bsky.richtext.facet#link", uri: m[0] });
  for (const m of text.matchAll(/(^|\s)#([\p{L}\p{N}_]{1,64})/gu)) {
    if (!/^\d+$/.test(m[2]!)) add(m.index + m[1]!.length, `#${m[2]}`, { $type: "app.bsky.richtext.facet#tag", tag: m[2]! });
  }
  for (const m of text.matchAll(MENTION)) {
    const did = await call(ctx, "GET", "/xrpc/com.atproto.identity.resolveHandle", { query: { handle: m[2] } }).then((r) => r.data.did, (e) => {
      if (e.code === "invalid_input" || e.code === "not_found") return null; // nobody by that name: it stays plain text
      throw e;
    });
    if (did) add(m.index + m[1]!.length, `@${m[2]}`, { $type: "app.bsky.richtext.facet#mention", did });
  }
  return facets.length ? facets : undefined;
}

async function replyOf(ctx: Ctx, query: ReturnType<typeof parts>) {
  const { data } = await call(ctx, "GET", "/xrpc/com.atproto.repo.getRecord", { query });
  const parent = { uri: data.uri, cid: data.cid };
  return { root: data.value?.reply?.root ?? parent, parent };
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if ([...new Intl.Segmenter().segment(input.text)].length > 300) throw fail("invalid_input", "the text has more than 300 characters");
  if (input.images && input.link) throw fail("invalid_input", "a post has images or a link's card, not both");
  const parent = input.replyTo ? parts(input.replyTo) : undefined;
  const { did, handle } = await session(ctx);
  const facets = await facetsOf(ctx, input.text);
  const reply = parent && await replyOf(ctx, parent);
  const images = [];
  for (const image of input.images ?? []) {
    const bytes = Buffer.from(image.contentBase64.replace(/^data:[^,]*,/, ""), "base64");
    if (!bytes.length) throw fail("invalid_input", "an image holds no bytes");
    const { data } = await call(ctx, "POST", "/xrpc/com.atproto.repo.uploadBlob", { body: bytes, headers: { "content-type": image.contentType ?? "image/jpeg" } });
    images.push({ image: data.blob, alt: image.alt });
  }
  const embed = images.length ? { $type: "app.bsky.embed.images", images }
    : input.link ? { $type: "app.bsky.embed.external", external: { uri: input.link.url, title: input.link.title, description: input.link.description ?? "" } }
    : undefined;
  const createdAt = input.createdAt ?? new Date((ctx as { now?: number }).now ?? Date.now()).toISOString();
  const { data } = await call(ctx, "POST", "/xrpc/com.atproto.repo.createRecord", {
    json: {
      repo: did, collection: "app.bsky.feed.post",
      record: { $type: "app.bsky.feed.post", text: input.text, createdAt, facets, reply, embed, langs: input.langs },
    },
    write: true,
  });
  return { status: "sent", uri: data.uri, cid: data.cid, url: webUrl(handle, data.uri) };
}
