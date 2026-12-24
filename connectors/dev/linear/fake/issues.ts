// A fake Linear on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/issues.ts   (prints its URL; bind it as the linear connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ message, extensions: {} }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/graphql", (req) => {
    const q = String(req.body.query);
    if (q.includes("issueUpdate")) return Response.json({ data: { issueUpdate: { success: true, issue: { id: "u1", identifier: "ENG-12", title: "Fix it", description: null, url: "https://linear.app/x/ENG-12", priority: 2, dueDate: null, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", state: { name: "Todo", type: "unstarted" }, assignee: { name: "Ada" }, team: { key: "ENG" }, project: null, labels: { nodes: [{ name: "bug" }] } } } } });
    if (q.includes("commentCreate")) return Response.json({ data: { commentCreate: { success: true, comment: { id: "c1", url: "https://linear.app/c1" } } } });
    if (q.includes("teams(")) return Response.json({ data: { teams: { nodes: [{ id: "t1", key: "ENG", name: "Engineering", states: { nodes: [{ id: "s1", name: "Todo", type: "unstarted" }] } }] } } });
    if (q.includes("issues(")) return Response.json({ data: { issues: { nodes: [{ id: "u1", identifier: "ENG-12", title: "Fix it", description: null, url: "https://linear.app/x/ENG-12", priority: 2, dueDate: null, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", state: { name: "Todo", type: "unstarted" }, assignee: { name: "Ada" }, team: { key: "ENG" }, project: null, labels: { nodes: [{ name: "bug" }] } }], pageInfo: { hasNextPage: true, endCursor: "e1" } } } });
    return Response.json({ data: { issue: { id: "u1", identifier: "ENG-12", title: "Fix it", description: null, url: "https://linear.app/x/ENG-12", priority: 2, dueDate: null, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", state: { name: "Todo", type: "unstarted" }, assignee: { name: "Ada" }, team: { key: "ENG" }, project: null, labels: { nodes: [{ name: "bug" }] } } } });
  }],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-linear-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Linear on ${startFake().url}`);
