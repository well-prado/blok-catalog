// A fake Home Assistant on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the home-assistant connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const LIGHT = { entity_id: "light.kitchen", state: "on", attributes: { brightness: 180 }, last_changed: "2026-12-24T10:00:00+00:00" };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/services/light/turn_on", () => Response.json([LIGHT])],
  ["GET", "/api/states/light.kitchen", () => Response.json(LIGHT)],
  ["GET", "/api/states", () => Response.json([LIGHT, { entity_id: "sensor.t", state: "21" }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-home-assistant-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Home Assistant on ${startFake().url}`);
