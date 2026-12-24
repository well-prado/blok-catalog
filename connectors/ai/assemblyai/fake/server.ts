// A fake AssemblyAI on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the assemblyai connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v2/upload", () => Response.json({ upload_url: "https://cdn.assemblyai.com/upload/u1" })],
  ["POST", "/v2/transcript", () => Response.json({ id: "t1", status: "queued" })],
  ["GET", "/v2/transcript/t1", () => Response.json({ id: "t1", status: "completed", text: "Olá, tudo bem? Tudo.", language_code: "pt", audio_duration: 4, confidence: 0.98, error: null, utterances: [{ speaker: "A", text: "Olá, tudo bem?", start: 80, end: 1500, confidence: 0.99, words: [] }, { speaker: "B", text: "Tudo.", start: 1700, end: 2400, confidence: 0.97, words: [] }] })],
  ["GET", "/v2/transcript/t1/srt", () => new Response("1\n00:00:00,080 --> 00:00:01,500\nOlá, tudo bem?\n")],
  ["DELETE", "/v2/transcript/t1", () => Response.json({ id: "t1", status: "completed", text: "Deleted by user." })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-assemblyai-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake AssemblyAI on ${startFake().url}`);
