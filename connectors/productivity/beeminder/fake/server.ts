// A fake Beeminder on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the beeminder connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/users/fake-beeminder-username/goals/weight/datapoints.json", () => Response.json({ timestamp: 1767225600, daystamp: "20260101", value: 130.1, comment: "ok", id: "4f9d", requestid: "r1" })],
  ["GET", "/users/fake-beeminder-username/goals/run.json", () => Response.json({ slug: "run", title: "Run", safebuf: 3, losedate: 1767484800, limsum: "+2 in 3 days", pledge: 5, todayta: true })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.query.get("auth_token") === "fake-beeminder-authtoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Beeminder on ${startFake().url}`);
