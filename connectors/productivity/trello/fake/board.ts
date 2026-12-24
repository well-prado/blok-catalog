// A fake Trello on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/board.ts   (prints its URL; bind it as the trello connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, error: `FAKE_${status}` });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/1/cards/c1", () => Response.json({ id: "c1", name: "Ship", desc: "", idList: "l1", idBoard: "b1", due: null, dueComplete: false, closed: false, labels: [{ name: "", color: "red" }], idMembers: ["m1"], shortUrl: "https://trello.com/c/1", dateLastActivity: "2026-12-01T00:00:00.000Z" })],
  ["DELETE", "/1/cards/c1", () => Response.json({ limits: {} })],
  ["POST", "/1/cards/c1/checklists", () => Response.json({ id: "k1" })],
  ["POST", "/1/checklists/k1/checkItems", () => Response.json({ id: "i1" })],
  ["POST", "/1/cards/c1/attachments", () => Response.json({ id: "at1" })],
  ["GET", "/1/members/me/boards", () => Response.json([{ id: "b1", name: "Work", shortUrl: "https://trello.com/b/1" }])],
  ["GET", "/1/boards/b1/lists", () => Response.json([{ id: "l1", name: "To do" }])],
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
