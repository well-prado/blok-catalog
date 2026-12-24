// A fake NASA on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the nasa connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: "FAKE", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/planetary/apod", () => Response.json({ date: "2026-01-01", title: "Moon", explanation: "The Moon.", media_type: "image", url: "https://apod.nasa.gov/a.jpg", hdurl: "https://apod.nasa.gov/b.jpg", service_version: "v1" })],
  ["GET", "/neo/rest/v1/feed", () => Response.json({ element_count: 1, near_earth_objects: { "2026-01-01": [{ id: "2418265", name: "418265", is_potentially_hazardous_asteroid: false, estimated_diameter: { meters: { estimated_diameter_min: 1338.5, estimated_diameter_max: 2992.5 } }, close_approach_data: [{ relative_velocity: { kilometers_per_hour: "51739.5" }, miss_distance: { kilometers: "26894001.5" } }] }] } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.query.get("api_key") === "fake-nasa-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake NASA on ${startFake().url}`);
