// A fake Strava on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the strava connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const RUN = { id: 12345678987654, name: "Morning Run", sport_type: "Run", distance: 5000.5, moving_time: 1500, elapsed_time: 1600, total_elevation_gain: 20, start_date: "2026-01-01T09:00:00Z" };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, errors: [] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/athlete/activities", () => Response.json([RUN])],
  ["POST", "/activities", () => Response.json(RUN, { status: 201 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-strava-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Strava on ${startFake().url}`);
