// A fake LlamaParse on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the llamaparse connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ detail: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v1/beta/files", () => Response.json({ id: "dfl-1", name: "nota.pdf", project_id: "p1" }, { status: 201 })],
  ["POST", "/api/v2/parse", () => Response.json({ id: "pjb-1", project_id: "p1", status: "PENDING" })],
  ["GET", "/api/v2/parse/pjb-1", (req) => Response.json(req.query.has("expand") ? { job: { id: "pjb-1", project_id: "p1", status: "COMPLETED", error_message: null, tier: "agentic" }, markdown: { pages: [{ page_number: 1, markdown: "# Nota", success: true }, { page_number: 2, error: "blank", success: false }] }, text: { pages: [{ page_number: 1, text: "Nota" }] } } : { job: { id: "pjb-1", project_id: "p1", status: "COMPLETED", error_message: null, tier: "agentic" } })],
  ["POST", "/api/v2/extract", () => Response.json({ id: "ext-1", file_input: "dfl-1", status: "PENDING" })],
  ["GET", "/api/v2/extract/ext-1", () => Response.json({ id: "ext-1", status: "COMPLETED", extract_result: { total: 10.5 }, error_message: null })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-llamaparse-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake LlamaParse on ${startFake().url}`);
