// A fake Reddit on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the reddit connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const POST = { kind: "t3", data: { name: "t3_1", title: "Hello", selftext: "First", url: "https://www.reddit.com/r/test/comments/1/hello/", permalink: "/r/test/comments/1/hello/", subreddit: "test", author: "ada", score: 5, num_comments: 1, over_18: false, created_utc: 1767225600.0 } };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, error: status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/r/test/top", () => Response.json({ kind: "Listing", data: { children: [POST], after: "t3_1" } })],
  ["GET", "/r/test/search", () => Response.json({ kind: "Listing", data: { children: [], after: null } })],
  ["GET", "/search", () => Response.json({ kind: "Listing", data: { children: [POST], after: null } })],
  ["GET", "/comments/1", () => Response.json([{ kind: "Listing", data: { children: [POST] } }, { kind: "Listing", data: { children: [{ kind: "t1", data: { name: "t1_1", parent_id: "t3_1", author: "bob", body: "Hi", score: 2, created_utc: 1767225601.0, replies: { kind: "Listing", data: { children: [{ kind: "t1", data: { name: "t1_2", parent_id: "t1_1", author: "ada", body: "Hey", score: 1, created_utc: 1767225602.0, replies: "" } }] } } } }, { kind: "more", data: { count: 7 } }] } }])],
  ["POST", "/api/submit", () => Response.json({ json: { errors: [], data: { url: "https://www.reddit.com/r/test/comments/1/hello/", id: "1", name: "t3_1" } } })],
  ["POST", "/api/comment", () => Response.json({ json: { errors: [], data: { things: [{ kind: "t1", data: { name: "t1_9" } }] } } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-reddit-accesstoken" && !!req.headers.get("user-agent");

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Reddit on ${startFake().url}`);
