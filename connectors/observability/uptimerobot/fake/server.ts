// A fake UptimeRobot on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the uptimerobot connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, code: "000-000" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/monitors", () => Response.json({ nextLink: "https://api.uptimerobot.com/v3/monitors?cursor=9&limit=50", data: [{ id: 1, friendlyName: "Site", url: "https://example.com", type: "HTTP", status: "UP", interval: 300 }] })],
  ["POST", "/monitors", () => Response.json({ id: 1, friendlyName: "Site", url: "https://example.com", type: "HTTP", status: "UP", interval: 300 }, { status: 201 })],
  ["POST", "/monitors/1/pause", () => Response.json({ id: 1, friendlyName: "Site", url: "https://example.com", type: "HTTP", status: "UP", interval: 300 })],
  ["POST", "/monitors/1/start", () => Response.json({ id: 1, friendlyName: "Site", url: "https://example.com", type: "HTTP", status: "UP", interval: 300 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-uptimerobot-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake UptimeRobot on ${startFake().url}`);
