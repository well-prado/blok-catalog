// A fake X on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/people.ts   (prints its URL; bind it as the x connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ title: "Refused", detail: message, status, type: "about:blank" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/2/users/by/username/ada", () => Response.json({ data: { id: "7", username: "ada", name: "Ada", description: "", public_metrics: { followers_count: 3, following_count: 2, tweet_count: 9 }, verified: false } })],
  ["GET", "/2/users/7/tweets", () => Response.json({ data: [{ id: "100", text: "Hi", created_at: "2026-12-01T00:00:00.000Z", public_metrics: { like_count: 1, retweet_count: 0, reply_count: 0 } }], meta: { newest_id: "100" } })],
  ["GET", "/2/users/me", () => Response.json({ data: { id: "7", username: "ada", name: "Ada", description: "", public_metrics: { followers_count: 3, following_count: 2, tweet_count: 9 }, verified: false } })],
  ["POST", "/2/users/7/likes", () => Response.json({ data: { liked: true } })],
  ["POST", "/2/users/7/retweets", () => Response.json({ data: { retweeted: true } })],
  ["POST", "/2/dm_conversations/with/8/messages", () => Response.json({ data: { dm_conversation_id: "7-8", dm_event_id: "e1" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-x-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake X on ${startFake().url}`);
