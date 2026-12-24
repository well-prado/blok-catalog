// A fake Hacker News on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the hacker-news connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const HIT = { objectID: "8863", title: "My YC app", url: "https://example.com", author: "dhouston", points: 104, num_comments: 71, created_at_i: 1175714200 };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/search", () => Response.json({ hits: [HIT], nbPages: 1 })],
  ["GET", "/items/8863", () => Response.json({ id: 8863, title: "My YC app", children: [{ id: 1, author: "ada", text: "<p>Nice", created_at_i: 5, children: [{ id: 2, author: "bob", text: "Yes", created_at_i: 6, children: [] }] }, { id: 3, author: null, text: null, created_at_i: 7, children: [] }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => true;

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Hacker News on ${startFake().url}`);
