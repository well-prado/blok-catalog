// A fake APITemplate.io on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the apitemplate connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ status: "error", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v2/create-pdf", () => Response.json({ download_url: "https://rest.apitemplate.io/v2/get-pdf/1", transaction_ref: "r1", status: "success", template_id: "t1" })],
  ["POST", "/v2/create-pdf-from-html", () => Response.json({ download_url: "https://rest.apitemplate.io/v2/get-pdf/1", transaction_ref: "r1", status: "success", template_id: "t1" })],
  ["POST", "/v2/create-image", () => Response.json({ download_url: "https://x/1.jpg", download_url_png: "https://x/1.png", transaction_ref: "r2", status: "success" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-key") === "fake-apitemplate-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake APITemplate.io on ${startFake().url}`);
