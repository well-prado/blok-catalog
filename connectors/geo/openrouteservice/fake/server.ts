// A fake OpenRouteService on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the openrouteservice connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: 2010, message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/openrouteservice/v2/directions/driving-car", () => Response.json({ routes: [{ summary: { distance: 98000.5, duration: 5400.1 }, segments: [{ distance: 98000.5, duration: 5400.1, steps: [{ distance: 98000.5, duration: 5400.1, type: 11, instruction: "Siga para leste", name: "-", way_points: [0, 5] }] }], geometry: "ghrlHkr~s@", way_points: [0, 5] }] })],
  ["POST", "/openrouteservice/v2/matrix/driving-car", () => Response.json({ durations: [[5400.1, null]], distances: [[98000.5, null]] })],
  ["POST", "/openrouteservice/v2/isochrones/foot-walking", () => Response.json({ type: "FeatureCollection", features: [{ type: "Feature", properties: { group_index: 0, value: 600, center: [-47.06, -22.9] }, geometry: { type: "Polygon", coordinates: [[[-47, -22], [-47, -23], [-46, -22], [-47, -22]]] } }] })],
  ["GET", "/pelias/v1/search", () => Response.json({ type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: [-46.65, -23.56] }, properties: { label: "Avenida Paulista 1000, São Paulo", layer: "address", confidence: 1 } }] })],
  ["GET", "/pelias/v1/reverse", () => Response.json({ type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: [-46.63, -23.55] }, properties: { label: "Praça da Sé, São Paulo", layer: "venue", distance: 0.25 } }] })],
  ["POST", "/vroom/v0", () => Response.json({ code: 0, summary: { cost: 5400, unassigned: 1 }, unassigned: [{ id: 8, type: "job", location: [-47.06, -22.9] }], routes: [{ vehicle: 1, cost: 5400, duration: 5400, steps: [{ type: "start", arrival: 0 }, { type: "job", id: 7, job: 7, arrival: 5400 }, { type: "end", arrival: 5700 }] }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-openrouteservice-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake OpenRouteService on ${startFake().url}`);
