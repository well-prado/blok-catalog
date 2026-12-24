// A fake monday.com on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the monday connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ message, extensions: { status_code: status } }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v2", (req) => {
    const q = String(req.body?.query);
    if (q.includes("create_item")) return Response.json({ data: { create_item: { id: "901", url: "https://x.monday.com/901" } } });
    if (q.includes("change_multiple_column_values")) return Response.json({ data: { change_multiple_column_values: { id: "901" } } });
    if (q.includes("next_items_page")) return Response.json({ data: { next_items_page: { cursor: null, items: [] } } });
    if (q.includes("items_page"))
      return Response.json({ data: { boards: [{ items_page: { cursor: "c2", items: [{ id: "901", name: "Ada", group: { id: "new" }, column_values: [{ id: "status", text: "Done", value: '{"index":1}' }] }] } }] } });
    return Response.json({ data: { me: { id: "4" } } });
  }],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-monday-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake monday.com on ${startFake().url}`);
