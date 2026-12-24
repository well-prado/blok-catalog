// A fake Creatomate on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the creatomate connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ hint: message, documentation: "https://creatomate.com/docs" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/renders", () => Response.json({ id: "rd1", status: "planned", url: "https://cdn.creatomate.com/renders/rd1.mp4", warnings: ["No element named Title"] }, { status: 202 })],
  ["GET", "/renders/rd1", () => Response.json({ id: "rd1", status: "succeeded", url: "https://cdn.creatomate.com/renders/rd1.mp4", width: 1080, height: 1920, duration: 12.5, metadata: "order-1" })],
  ["GET", "/templates", () => Response.json([{ id: "tpl_1", name: "Reel", tags: ["reels"] }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-creatomate-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Creatomate on ${startFake().url}`);
