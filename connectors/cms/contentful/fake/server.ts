// A fake Contentful Content Delivery API (one space, environments master and staging) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the contentful connection's apiBase and
// accessToken)
// Answers follow Contentful's documented shapes: GET /spaces/{space}/environments/{env}/entries with `Authorization:
// Bearer <token>` → {sys: {type: "Array"}, total, skip, limit, items, includes: {Entry, Asset}}; errors as {sys: {type:
// "Error", id}, message}. It filters by content_type, sys.id and fields.<name> equality, orders by one field, pages with
// limit and skip, and includes what the items link to one level deep.
import { startFakeHttp } from "../../../../kit/fake-http";

export const TOKEN = "fake-contentful-token";
export const SPACE = "fakespace";

const sys = (id: string, type: string, extra: Record<string, any> = {}): Record<string, any> => ({ id, type, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z", locale: "en-US", revision: 3, ...extra });
const link = (linkType: string, id: string) => ({ sys: { type: "Link", linkType, id } });

export const ENTRIES = [
  {
    sys: sys("post1", "Entry", { contentType: { sys: { type: "Link", linkType: "ContentType", id: "blogPost" } } }),
    metadata: { tags: [{ sys: { type: "Link", linkType: "Tag", id: "news" } }] },
    fields: { title: "Hello", slug: "hello", author: link("Entry", "author1"), hero: link("Asset", "img1") },
  },
  {
    sys: sys("post2", "Entry", { contentType: { sys: { type: "Link", linkType: "ContentType", id: "blogPost" } } }),
    metadata: { tags: [] },
    fields: { title: "Again", slug: "again" },
  },
  {
    sys: sys("author1", "Entry", { contentType: { sys: { type: "Link", linkType: "ContentType", id: "author" } } }),
    metadata: { tags: [] },
    fields: { name: "Ada" },
  },
];

export const ASSETS = [
  {
    sys: sys("img1", "Asset"),
    fields: {
      title: "Hero",
      file: { url: "//images.ctfassets.net/fakespace/img1/hero.png", fileName: "hero.png", contentType: "image/png", details: { size: 1234, image: { width: 800, height: 600 } } },
    },
  },
];

const error = (status: number, id: string, message: string) => Response.json({ sys: { type: "Error", id }, message, requestId: "req-1" }, { status });

export function startFakeContentful() {
  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${TOKEN}`)
      return error(401, "AccessTokenInvalid", "The access token you sent could not be found or is invalid.");
    const m = /^\/spaces\/([^/]+)\/environments\/([^/]+)\/entries$/.exec(req.path);
    if (!m || m[1] !== SPACE || !["master", "staging"].includes(m[2]!)) return error(404, "NotFound", "The resource could not be found.");
    const q = req.query;
    for (const k of q.keys()) if (k.startsWith("fields.") && !q.get("content_type")) return error(400, "InvalidQuery", "The query you sent was invalid. Probably a filter or ordering specification is not applicable to the type of a field.");
    let items = ENTRIES.filter((e) => {
      if (q.get("content_type") && e.sys.contentType.sys.id !== q.get("content_type")) return false;
      if (q.get("sys.id") && e.sys.id !== q.get("sys.id")) return false;
      for (const [k, v] of q) if (k.startsWith("fields.") && String((e.fields as any)[k.slice(7)]) !== v) return false;
      return true;
    });
    const order = q.get("order");
    if (order) {
      const desc = order.startsWith("-");
      const field = order.replace(/^-/, "").replace(/^fields\./, "");
      items = [...items].sort((a: any, b: any) => String(a.fields[field] ?? a.sys[field.replace("sys.", "")]).localeCompare(String(b.fields[field] ?? b.sys[field.replace("sys.", "")])) * (desc ? -1 : 1));
    }
    const limit = Number(q.get("limit") ?? 100);
    const skip = Number(q.get("skip") ?? 0);
    if (limit > 1000) return error(400, "BadRequest", "The limit parameter must be at most 1000.");
    const page = items.slice(skip, skip + limit);
    const links = page.flatMap((e) => Object.values(e.fields).filter((v: any) => v?.sys?.type === "Link")) as any[];
    const include = Number(q.get("include") ?? 1);
    return Response.json({
      sys: { type: "Array" },
      total: items.length,
      skip,
      limit,
      items: page.map((e) => (q.get("locale") ? { ...e, sys: { ...e.sys, locale: q.get("locale") } } : e)),
      ...(include > 0 && links.length
        ? {
            includes: {
              Entry: ENTRIES.filter((e) => links.some((l) => l.sys.linkType === "Entry" && l.sys.id === e.sys.id)),
              Asset: ASSETS.filter((a) => links.some((l) => l.sys.linkType === "Asset" && l.sys.id === a.sys.id)),
            },
          }
        : {}),
    });
  });
  return fake;
}

if (import.meta.main) {
  const fake = startFakeContentful();
  console.log(`fake Contentful on ${fake.url}  (spaceId ${SPACE}, accessToken ${TOKEN})`);
}
