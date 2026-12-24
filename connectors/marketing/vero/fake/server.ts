// A fake Vero on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the vero connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ status, message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/users/track", () => Response.json({ status: 200, message: "Success." })],
  ["POST", "/events/track", () => Response.json({ status: 200, message: "Success." })],
  ["PUT", "/users/tags/edit", () => Response.json({ status: 200, message: "Success." })],
  ["POST", "/users/unsubscribe", () => Response.json({ status: 200, message: "Success." })],
  ["POST", "/users/resubscribe", () => Response.json({ status: 200, message: "Success." })],
  ["POST", "/users/delete", () => Response.json({ status: 200, message: "Success." })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.body.auth_token === "fake-vero-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Vero on ${startFake().url}`);
