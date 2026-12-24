// A fake Bubble on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the bubble connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ statusCode: status, body: { status: "FAKE", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/obj/rentalunit", () => Response.json({ response: { cursor: 0, results: [{ _id: "1x2", name: "A" }], count: 1, remaining: 0 } })],
  ["POST", "/obj/usernote", () => Response.json({ status: "success", id: "1x3" }, { status: 201 })],
  ["PATCH", "/obj/note/1x3", () => new Response(null, { status: 204 })],
  ["POST", "/wf/notify", () => Response.json({ status: "success", response: { sent: true } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-bubble-apitoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Bubble on ${startFake().url}`);
