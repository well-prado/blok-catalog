// A fake Leonardo.Ai on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the leonardo connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message, path: "$", code: "unexpected" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v2/generations", () => Response.json({ generate: { generationId: "g1", cost: { amount: "0.7071", unit: "DOLLARS" }, apiCreditCost: null } })],
  ["GET", "/v1/generations/g1", () => Response.json({ generations_by_pk: { id: "g1", status: "COMPLETE", generated_images: [{ id: "i1", url: "https://cdn.leonardo.ai/a.jpg", nsfw: false, motionMP4URL: null }] } })],
  ["GET", "/v2/models", () => Response.json({ productionApiAvailableModels: [{ id: "FLUX_SCHNELL", name: "FLUX Schnell", parameters: { type: "object" } }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-leonardo-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Leonardo.Ai on ${startFake().url}`);
