// A fake Jira on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/site.ts   (prints its URL; bind it as the jira connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errorMessages: [message], errors: {} });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/rest/api/3/search/jql", () => Response.json({ isLast: false, nextPageToken: "t2", issues: [{ id: "1", key: "ENG-7", fields: { summary: "It breaks", description: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "Steps" }, { type: "hardBreak" }, { type: "text", text: "Two" }] }] }, status: { name: "Doing", statusCategory: { name: "In Progress" } }, issuetype: { name: "Bug" }, priority: { name: "High" }, assignee: { accountId: "a1", displayName: "Ada" }, reporter: null, labels: ["p1"], created: "2026-12-01", updated: "2026-12-02", duedate: null } }] })],
  ["GET", "/rest/api/3/issue/ENG-7", () => Response.json({ id: "1", key: "ENG-7", fields: { summary: "It breaks", description: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "Steps" }, { type: "hardBreak" }, { type: "text", text: "Two" }] }] }, status: { name: "Doing", statusCategory: { name: "In Progress" } }, issuetype: { name: "Bug" }, priority: { name: "High" }, assignee: { accountId: "a1", displayName: "Ada" }, reporter: null, labels: ["p1"], created: "2026-12-01", updated: "2026-12-02", duedate: null } })],
  ["PUT", "/rest/api/3/issue/ENG-7", () => new Response(null, { status: 204 })],
  ["GET", "/rest/api/3/issue/ENG-7/transitions", () => Response.json({ transitions: [{ id: "21", name: "Start", to: { name: "Doing" } }, { id: "31", name: "Finish", to: { name: "Done" } }] })],
  ["POST", "/rest/api/3/issue/ENG-7/transitions", () => new Response(null, { status: 204 })],
  ["POST", "/rest/api/3/issue/ENG-7/comment", () => Response.json({ id: "50" })],
  ["POST", "/rest/api/3/issue/ENG-7/attachments", () => Response.json([{ id: "70", filename: "a.txt" }])],
  ["GET", "/rest/api/3/user/search", () => Response.json([{ accountId: "a1", accountType: "atlassian", displayName: "Ada", emailAddress: "", active: true }, { accountId: "b", accountType: "app", displayName: "Bot" }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic YWRhQGV4YW1wbGUuY29tOmZha2UtamlyYS1hcGl0b2tlbg==";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Jira on ${startFake().url}`);
