// A fake Brandfetch on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the brandfetch connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/brands/domain/acme.com", () => Response.json({ name: "Acme", domain: "acme.com", description: "Things", logos: [{ type: "logo", theme: "dark", formats: [{ format: "svg", src: "https://cdn.brandfetch.io/x.svg", width: 10, height: 5 }] }], colors: [{ hex: "#006BFF", type: "accent" }], fonts: [{ name: "Inter", type: "title" }], links: [{ name: "twitter", url: "https://twitter.com/acme" }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-brandfetch-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Brandfetch on ${startFake().url}`);
