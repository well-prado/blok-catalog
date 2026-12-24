// A fake lemlist on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the lemlist connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/campaigns/cam_1/leads/", () => Response.json({ _id: "lea_1", contactId: "ctc_1", campaignId: "cam_1", campaignName: "Launch", email: "ada@example.com" })],
  ["GET", "/leads/ada%40example.com", () => Response.json([{ _id: "lea_1", state: "emailsSent", status: "running", isPaused: false, campaign: { id: "cam_1", name: "Launch", status: "running" } }])],
  ["GET", "/campaigns", () => Response.json([{ _id: "cam_1", name: "Launch", status: "running", createdAt: "2026-12-01T00:00:00Z" }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic OmZha2UtbGVtbGlzdC1hcGlrZXk=";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake lemlist on ${startFake().url}`);
