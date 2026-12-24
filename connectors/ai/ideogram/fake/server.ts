// A fake Ideogram on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the ideogram connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/image/generate/auto", () => Response.json({ generation_id: "g1", seed: 1 })],
  ["POST", "/image/remix/auto", () => Response.json({ generation_id: "g1", seed: 1 })],
  ["POST", "/image/remove-background/ideogram-1", () => Response.json({ generation_id: "g1" })],
  ["GET", "/generations/g1", () => Response.json({ generation_id: "g1", status: "completed", created: "2026-01-01T00:00:00Z", data: [{ object_type: "image.generation", url: "https://ideogram.ai/a.png", prompt: "a poster", resolution: "1024x1024", seed: 1, is_image_safe: true }, { object_type: "image.generation", url: "", prompt: "a poster", resolution: "1024x1024", seed: 2, is_image_safe: false }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("api-key") === "fake-ideogram-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Ideogram on ${startFake().url}`);
