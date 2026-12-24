// A fake Bluesky on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the bluesky connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: "Refused", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/xrpc/com.atproto.repo.createRecord", () => Response.json({ uri: "at://did:plc:loja/app.bsky.feed.post/3k1", cid: "bafy1", validationStatus: "valid" })],
  ["POST", "/xrpc/com.atproto.repo.uploadBlob", () => Response.json({ blob: { $type: "blob", ref: { $link: "bafk1" }, mimeType: "image/png", size: 2 } })],
  ["GET", "/xrpc/com.atproto.identity.resolveHandle", (req) => req.query.get("handle") === "ana.test" ? Response.json({ did: "did:plc:ana" }) : Response.json(refusal(400, "Unable to resolve handle"), { status: 400 })],
  ["GET", "/xrpc/com.atproto.repo.getRecord", (req) => Response.json({ uri: `at://did:plc:ana/app.bsky.feed.post/${req.query.get("rkey")}`, cid: "bafy2", value: { text: "?", ...(req.query.get("rkey") === "3k3" ? { reply: { root: { uri: "at://did:plc:ana/app.bsky.feed.post/3k2", cid: "bafy0" }, parent: { uri: "x", cid: "y" } } } : {}) } })],
  ["POST", "/xrpc/com.atproto.repo.deleteRecord", () => Response.json({})],
  ["GET", "/xrpc/app.bsky.actor.getProfile", () => Response.json({ did: "did:plc:z", handle: "bsky.app", displayName: "Bluesky", followersCount: 9, followsCount: 1, postsCount: 5 })],
  ["GET", "/xrpc/app.bsky.feed.getAuthorFeed", () => Response.json({ feed: [{ post: { uri: "at://did:plc:z/app.bsky.feed.post/3k1", cid: "bafy1", author: { did: "did:plc:z", handle: "bsky.app" }, record: { text: "Oi", createdAt: "2026-01-01T00:00:00Z" }, likeCount: 3, repostCount: 1, replyCount: 0 } }, { post: { uri: "at://did:plc:z/app.bsky.feed.post/3k1", cid: "bafy1", author: { did: "did:plc:z", handle: "bsky.app" }, record: { text: "Oi", createdAt: "2026-01-01T00:00:00Z" }, likeCount: 3, repostCount: 1, replyCount: 0 }, reason: { $type: "app.bsky.feed.defs#reasonRepost" } }], cursor: "c1" })],
  ["GET", "/xrpc/app.bsky.feed.searchPosts", () => Response.json({ posts: [{ uri: "at://did:plc:z/app.bsky.feed.post/3k1", cid: "bafy1", author: { did: "did:plc:z", handle: "bsky.app" }, record: { text: "Oi", createdAt: "2026-01-01T00:00:00Z" }, likeCount: 3, repostCount: 1, replyCount: 0 }], cursor: "c1" })],
  ["GET", "/xrpc/app.bsky.notification.listNotifications", () => Response.json({ notifications: [{ uri: "at://did:plc:ana/app.bsky.feed.post/3k9", cid: "b", author: { did: "did:plc:ana", handle: "ana.test" }, reason: "reply", reasonSubject: "at://did:plc:loja/app.bsky.feed.post/3k1", record: { text: "Quero!" }, isRead: false, indexedAt: "2026-01-01T00:00:00Z" }] })],
  ["POST", "/xrpc/com.atproto.server.createSession", () => Response.json({ did: "did:plc:loja", handle: "loja.test", accessJwt: "x.eyJleHAiOjQxMDI0NDQ4MDB9.y", refreshJwt: "r" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.path === "/xrpc/com.atproto.server.createSession" || req.headers.get("authorization") === "Bearer x.eyJleHAiOjQxMDI0NDQ4MDB9.y";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Bluesky on ${startFake().url}`);
