// A fake the Google Slides API on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the google connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v1/presentations/p1", () => Response.json({ presentationId: "p1", title: "Demo", slides: [{ objectId: "s1", pageElements: [{ shape: { text: { textElements: [{ paragraphMarker: {} }, { textRun: { content: "Olá\n" } }] } } }, { image: {} }] }] })],
  ["POST", "/v1/presentations/p1:batchUpdate", () => Response.json({ presentationId: "p1", replies: [{ replaceAllText: { occurrencesChanged: 2 } }, { replaceAllShapesWithImage: {} }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-google-slides-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake the Google Slides API on ${startFake().url}`);
