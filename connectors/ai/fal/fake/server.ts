// A fake fal on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the fal connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ detail: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/fal-ai/flux/schnell", () => Response.json({ request_id: "r1", queue_position: 0 })],
  ["GET", "/fal-ai/flux/requests/r1/status", () => Response.json({ status: "COMPLETED", request_id: "r1", metrics: { inference_time: 3.4 } })],
  ["PUT", "/fal-ai/flux/requests/r1/cancel", () => Response.json({ status: "CANCELLATION_REQUESTED" }, { status: 202 })],
  ["GET", "/fal-ai/flux/requests/r1", () => Response.json({ images: [{ url: "https://fal.media/a.png" }] })],
  ["GET", "/fal-ai/flux/requests/r2/status", () => Response.json({ status: "COMPLETED", request_id: "r2", error: "Invalid status code: 422", error_type: "bad_request" })],
  ["GET", "/fal-ai/flux/requests/r3/status", () => Response.json({ status: "IN_QUEUE", request_id: "r3", queue_position: 2 })],
  ["GET", "/.well-known/jwks.json", () => Response.json({ keys: [{ kty: "OKP", crv: "Ed25519", kid: "k1", x: "6kpsY-KcUgq-9VB7Ey7F-ZVHdq6-vnuSQh7qaRRG0iw", use: "sig" }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Key fake-fal-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake fal on ${startFake().url}`);
