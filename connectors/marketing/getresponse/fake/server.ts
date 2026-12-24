// A fake GetResponse on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the getresponse connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ httpStatus: status, code: 1, codeDescription: "fake", message, context: {}, uuid: "u" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/contacts", () => new Response(null, { status: 202 })],
  ["GET", "/contacts", () => Response.json([{ contactId: "pV3r", name: "Ada", email: "ada@example.com", campaign: { campaignId: "C1", href: "x", name: "news" }, createdOn: "2026-01-01T00:00:00Z", href: "x" }])],
  ["GET", "/campaigns", () => Response.json([{ campaignId: "C1", name: "news", isDefault: "true", createdOn: "2026-01-01T00:00:00Z", href: "x" }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-auth-token") === "api-key fake-getresponse-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake GetResponse on ${startFake().url}`);
