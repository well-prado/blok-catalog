// A fake Supabase on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/project.ts   (prints its URL; bind it as the supabase connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: "PGRST000", message, details: null, hint: null });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["PATCH", "/rest/v1/leads", () => Response.json([{ id: 7, stage: "won" }])],
  ["DELETE", "/rest/v1/leads", () => Response.json([{ id: 7 }])],
  ["POST", "/rest/v1/rpc/match_docs", () => Response.json([{ id: 1 }])],
  ["POST", "/functions/v1/hello", () => Response.json({ hi: "Ada" })],
  ["GET", "/storage/v1/object/docs/a/b%20c.txt", () => new Response("hi", { headers: { "content-type": "text/plain" } })],
  ["POST", "/storage/v1/object/list/docs", () => Response.json([{ name: "b.txt", id: "1", updated_at: "2026-12-01T00:00:00Z", metadata: { size: 2, mimetype: "text/plain" } }, { name: "old", id: null, updated_at: null, metadata: null }])],
  ["DELETE", "/storage/v1/object/docs", () => Response.json([{ name: "a/b.txt" }])],
  ["POST", "/storage/v1/object/sign/docs/a.txt", () => Response.json({ signedURL: "/object/sign/docs/a.txt?token=t" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("apikey") === "fake-supabase-servicekey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Supabase on ${startFake().url}`);
