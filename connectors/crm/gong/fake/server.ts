// A fake Gong on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the gong connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ requestId: "x", errors: [message] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v2/calls", () => Response.json({ requestId: "x", records: { totalRecords: 1, currentPageSize: 1, currentPageNumber: 0 }, calls: [{ id: "7782", url: "https://app.gong.io/call?id=7782", title: "Demo", started: "2026-01-01T00:00:00Z", duration: 460, primaryUserId: "2345", direction: "Outbound" }] })],
  ["POST", "/v2/calls/transcript", () => Response.json({ requestId: "x", callTranscripts: [{ callId: "7782", transcript: [{ speakerId: "6432", topic: "Pricing", sentences: [{ start: 1000, end: 2000, text: "Hello." }, { start: 2100, end: 3000, text: "How much?" }] }] }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1nb25nLWFjY2Vzc2tleTpmYWtlLWdvbmctYWNjZXNza2V5c2VjcmV0";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Gong on ${startFake().url}`);
