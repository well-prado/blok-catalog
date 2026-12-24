// A fake Trello on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the trello connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const CARD = { id: "c1", name: "Call Ada", desc: "", idList: "l1", closed: false, due: null, shortUrl: "https://trello.com/c/c1" };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, error: `FAKE_${status}` });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/1/cards", () => Response.json(CARD)],
  ["PUT", "/1/cards/c1", () => Response.json(CARD)],
  ["GET", "/1/boards/*/cards", () => Response.json([CARD])],
  ["GET", "/1/lists/*/cards", () => Response.json([CARD])],
  ["POST", "/1/cards/c1/actions/comments", () => Response.json({ id: "a1", type: "commentCard" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === 'OAuth oauth_consumer_key="fake-trello-key", oauth_token="fake-trello-token"';

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Trello on ${startFake().url}`);
