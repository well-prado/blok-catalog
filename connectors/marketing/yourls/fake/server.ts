// A fake YOURLS on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the yourls connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// Every action is a POST to one path: the action field picks the answer.
const act = (req: Recorded) => {
  const action = new URLSearchParams(req.body).get("action");
  if (action === "shorturl") return { url: { keyword: "ozh", url: "https://example.com/a", title: "A" }, status: "success", message: "added", title: "A", shorturl: "https://sho.rt/ozh", statusCode: "200" };
  if (action === "expand") return { keyword: "ozh", shorturl: "https://sho.rt/ozh", longurl: "https://example.com/a", title: "A", message: "success", statusCode: "200" };
  return { statusCode: "200", message: "success", link: { shorturl: "https://sho.rt/ozh", url: "https://example.com/a", title: "A", timestamp: "2026-01-01 00:00:00", ip: "127.0.0.1", clicks: "12" } };
};

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, errorCode: String(status) });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/yourls-api.php", (req) => Response.json(act(req))],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => new URLSearchParams(req.body).get("signature") === "fake-yourls-signature";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake YOURLS on ${startFake().url}`);
