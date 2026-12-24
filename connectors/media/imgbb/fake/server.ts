// A fake ImgBB on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the imgbb connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ status_code: status, error: { message, code: 0 } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/upload", () => Response.json({ data: { id: "2ndCYJK", title: "cat", url_viewer: "https://ibb.co/2ndCYJK", url: "https://i.ibb.co/w04/cat.gif", thumb: { url: "https://i.ibb.co/2nd/cat.gif" }, delete_url: "https://ibb.co/2ndCYJK/670a" }, success: true, status: 200 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.query.get("key") === "fake-imgbb-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake ImgBB on ${startFake().url}`);
