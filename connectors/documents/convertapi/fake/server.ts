// A fake ConvertAPI on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the convertapi connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ Code: status * 10 + 1, Message: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/convert/docx/to/pdf", () => Response.json({ ConversionCost: 1, Files: [{ FileName: "a.pdf", FileExt: "pdf", FileSize: 2, FileId: "f1", Url: "https://v2.convertapi.com/d/f1/a.pdf" }] })],
  ["POST", "/async/convert/docx/to/pdf", (req) => Response.json({ JobId: req.query.get("JobId") })],
  ["GET", "/async/job/j1", () => Response.json({ ConversionCost: 1, Files: [{ FileName: "a.pdf", FileExt: "pdf", FileSize: 2, FileId: "f1", Url: "https://v2.convertapi.com/d/f1/a.pdf" }] })],
  ["GET", "/user", () => Response.json({ Active: true, FullName: "Ana", Email: "ana@example.com", ConversionsTotal: 5000, ConversionsConsumed: 1642 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-convertapi-apitoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake ConvertAPI on ${startFake().url}`);
