// A fake the Google Docs API on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the google connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const DOC = {
  documentId: "d1", title: "Contrato",
  body: { content: [
    { endIndex: 1 },
    { paragraph: { elements: [{ textRun: { content: "Olá, " } }, { textRun: { content: "{{nome}}\n" } }] } },
    { table: { tableRows: [{ tableCells: [{ content: [{ paragraph: { elements: [{ textRun: { content: "A\n" } }] } }] }, { content: [{ paragraph: { elements: [{ textRun: { content: "B\n" } }] } }] }] }] } },
  ] },
};

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/documents", () => Response.json(DOC)],
  ["POST", "/v1/documents/*", (req) => Response.json({ documentId: "d1", replies: (req.body?.requests ?? []).map((r: any) => (r.replaceAllText ? { replaceAllText: { occurrencesChanged: r.replaceAllText.containsText.text === "{{nome}}" ? 1 : undefined } } : {})) })],
  ["GET", "/v1/documents/d1", () => Response.json(DOC)],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-google-docs-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake the Google Docs API on ${startFake().url}`);
