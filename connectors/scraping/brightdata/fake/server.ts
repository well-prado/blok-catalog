// A fake Bright Data on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the brightdata connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/request", (req) => Response.json(req.body.format === "raw" ? { organic: [{ link: "https://example.com", title: "Hi", description: "Text", rank: 1 }] } : { status_code: 200, headers: {}, body: "# Hi" })],
  ["POST", "/datasets/v3/trigger", () => Response.json({ snapshot_id: "s_1" })],
  ["GET", "/datasets/v3/progress/s_1", () => Response.json({ snapshot_id: "s_1", dataset_id: "gd_x", status: "starting" })],
  ["GET", "/datasets/v3/snapshot/s_1", () => Response.json([{ name: "Ada" }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-brightdata-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Bright Data on ${startFake().url}`);
