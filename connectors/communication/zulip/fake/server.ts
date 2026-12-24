// A fake Zulip on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the zulip connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ result: "error", msg: message, code: "FAKE" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v1/messages", () => Response.json({ result: "success", msg: "", id: 42 })],
  ["GET", "/api/v1/messages", () => Response.json({ result: "success", msg: "", messages: [{ id: 42, sender_full_name: "Ada", subject: "deploys", content: "Done", timestamp: 1767225600 }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS16dWxpcC1lbWFpbDpmYWtlLXp1bGlwLWFwaWtleQ==";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Zulip on ${startFake().url}`);
