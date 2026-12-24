// A fake Runway on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the runway connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/text_to_video", () => Response.json({ id: "t1", estimatedCost: { credits: 60 } })],
  ["POST", "/v1/image_to_video", () => Response.json({ id: "t2" })],
  ["POST", "/v1/text_to_image", () => Response.json({ id: "t1", estimatedCost: { credits: 5 } })],
  ["GET", "/v1/tasks/t1", () => Response.json({ id: "t1", status: "SUCCEEDED", createdAt: "2026-01-01T00:00:00Z", output: ["https://runway.example/a.mp4"], cost: { credits: 60 } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-runway-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Runway on ${startFake().url}`);
