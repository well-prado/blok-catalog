// A fake Upload-Post on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the upload-post connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ success: false, message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/upload_text", () => Response.json({ success: true, message: "Text post initiated successfully in background.", request_id: "q1", total_platforms: 2 })],
  ["POST", "/api/upload_photos", () => Response.json({ success: true, job_id: "j1", scheduled_date: "2026-02-01T13:00:00Z" }, { status: 202 })],
  ["POST", "/api/upload", () => Response.json({ success: true, request_id: "q2" })],
  ["GET", "/api/uploadposts/status", () => Response.json({ request_id: "q1", external_id: "order-1", status: "completed", completed: 2, total: 2, results: [{ platform: "x", success: true, message: "Published", url: "https://x.com/a/1" }, { platform: "linkedin", success: false, skipped: true, error: "Profile loja has no Linkedin account configured" }] })],
  ["DELETE", "/api/uploadposts/schedule/j1", () => Response.json({ success: true })],
  ["GET", "/api/uploadposts/users", () => Response.json({ success: true, limit: 2, plan: "basic", profiles: [{ username: "loja", social_accounts: { tiktok: "", instagram: { display_name: "Loja", handle: "loja.br" } } }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Apikey fake-upload-post-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Upload-Post on ${startFake().url}`);
