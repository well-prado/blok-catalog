// A fake Hunter on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the hunter connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ id: "refused", code: status, details: message }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v2/email-finder", () => Response.json({ data: { email: "ada@example.com", score: 97, position: "CTO", verification: { date: "2026-12-01", status: "valid" } } })],
  ["GET", "/v2/email-verifier", () => Response.json({ data: { status: "valid", score: 100, email: "ada@example.com" } })],
  ["GET", "/v2/domain-search", () => Response.json({ data: { organization: "Example", pattern: "{first}", emails: [{ value: "ada@example.com", first_name: "Ada", confidence: 92 }] }, meta: { results: 1 } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-key") === "fake-hunter-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Hunter on ${startFake().url}`);
