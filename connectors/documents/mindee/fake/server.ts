// A fake Mindee on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the mindee connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ detail: message, title: "Refused", code: `${status}-000`, status, errors: [] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v2/products/extraction/enqueue", () => Response.json({ job: { id: "j1", status: "Processing", polling_url: "https://api-v2.mindee.net/v2/jobs/j1", result_url: null } }, { status: 202 })],
  ["GET", "/v2/jobs/j1", () => Response.json({ job: { id: "j1", status: "Processed", result_url: "https://api-v2.mindee.net/v2/products/extraction/results/r1" } })],
  ["GET", "/v2/jobs/j2", () => Response.json({ job: { id: "j2", status: "Processing", result_url: null } })],
  ["GET", "/v2/jobs/j3", () => Response.json({ job: { id: "j3", status: "Failed", result_url: null, error: { detail: "not a document" } } })],
  ["GET", "/v2/products/extraction/results/r1", () => Response.json({ inference: { id: "r1", file: { name: "a.pdf", page_count: 1 }, result: { fields: { total: { value: 12.5 } }, raw_text: { pages: [{ content: "Total 12.50" }] } } } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-mindee-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Mindee on ${startFake().url}`);
