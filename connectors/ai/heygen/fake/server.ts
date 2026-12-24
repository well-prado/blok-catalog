// A fake HeyGen on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the heygen connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: "refused", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/videos", () => Response.json({ data: { video_id: "v1", status: "waiting" } })],
  ["GET", "/videos/v1", () => Response.json({ data: { id: "v1", status: "completed", video_url: "https://files.heygen.ai/v1.mp4", thumbnail_url: "https://files.heygen.ai/v1.jpg", duration: 12.5 } })],
  ["POST", "/video-translations", () => Response.json({ data: { video_translation_ids: ["t1"] } })],
  ["GET", "/video-translations/t1", () => Response.json({ data: { id: "t1", status: "failed", output_language: "Spanish", failure_message: "No speech found" } })],
  ["GET", "/avatars/looks", () => Response.json({ data: [{ id: "look_1", name: "Ana", avatar_type: "studio_avatar", gender: "female", default_voice_id: "voice_1", preview_image_url: "https://files.heygen.ai/ana.png" }], has_more: true, next_token: "n1" })],
  ["GET", "/models/audio/voices", () => Response.json({ data: [{ voice_id: "voice_1", mode: "instant", name: "Bia", language: "pt", locale: "pt-BR", gender: "female", status: "ACTIVE", created_at: 1, preview_audio_url: null }], has_more: false, next_token: null })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-key") === "fake-heygen-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake HeyGen on ${startFake().url}`);
