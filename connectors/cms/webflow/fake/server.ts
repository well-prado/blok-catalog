// A fake Webflow on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the webflow connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const ITEM = { id: "i1", isDraft: false, isArchived: false, lastPublished: null, lastUpdated: "2026-12-24T10:00:00Z", createdOn: "2026-12-24T10:00:00Z", fieldData: { name: "Hello", slug: "hello" } };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, code: "fake", details: [] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/collections/*/items", () => Response.json(ITEM, { status: 202 })],
  ["POST", "/collections/*/items/live", () => Response.json(ITEM, { status: 202 })],
  ["PATCH", "/collections/c1/items/i1", () => Response.json(ITEM)],
  ["GET", "/collections/c1/items", () => Response.json({ items: [ITEM], pagination: { limit: 100, offset: 0, total: 1 } })],
  ["POST", "/collections/c1/items/publish", () => Response.json({ publishedItemIds: ["i1"], errors: [] }, { status: 202 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-webflow-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Webflow on ${startFake().url}`);
