// A fake Sentry on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/issues.ts   (prints its URL; bind it as the sentry connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ detail: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/api/0/organizations/fake-sentry-organization/issues/", () => Response.json([{ id: "9", shortId: "WEB-1", title: "TypeError", culprit: "app.js", level: "error", status: "unresolved", count: "12", userCount: 3, firstSeen: "2026-12-01T00:00:00Z", lastSeen: "2026-12-02T00:00:00Z", project: { slug: "web" }, permalink: "https://acme.sentry.io/issues/9/" }], { headers: { link: '<https://x>; rel="previous"; results="false"; cursor="0:0:1", <https://x>; rel="next"; results="true"; cursor="0:25:0"' } })],
  ["GET", "/api/0/organizations/fake-sentry-organization/issues/9/", () => Response.json({ id: "9", shortId: "WEB-1", title: "TypeError", culprit: "app.js", level: "error", status: "unresolved", count: "12", userCount: 3, firstSeen: "2026-12-01T00:00:00Z", lastSeen: "2026-12-02T00:00:00Z", project: { slug: "web" }, permalink: "https://acme.sentry.io/issues/9/" })],
  ["GET", "/api/0/organizations/fake-sentry-organization/issues/9/events/latest/", () => Response.json({ eventID: "e1", dateCreated: "2026-12-02T00:00:00Z", tags: [{ key: "browser", value: "Chrome" }], entries: [{ type: "exception", data: { values: [{ type: "TypeError", value: "x is null", stacktrace: { frames: [{ filename: "a.js", lineNo: 1, function: "main" }, { filename: "b.js", lineNo: 2, function: "run" }] } }] } }] })],
  ["PUT", "/api/0/organizations/fake-sentry-organization/issues/9/", () => Response.json({ status: "resolved" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-sentry-authtoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Sentry on ${startFake().url}`);
