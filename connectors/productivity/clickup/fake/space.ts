// A fake ClickUp on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/space.ts   (prints its URL; bind it as the clickup connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ err: message, ECODE: `FAKE_${status}` });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/task/8x", () => Response.json({ id: "8x", name: "Ship", text_content: "Do it", status: { status: "open" }, priority: { priority: "high" }, assignees: [{ email: "ada@example.com" }], tags: [{ name: "web" }], due_date: null, list: { id: "l1" }, parent: null, url: "https://app.clickup.com/t/8x", date_updated: "1700000000000", custom_fields: [{ id: "f1", name: "Cost", type: "currency", value: "10" }] })],
  ["DELETE", "/task/8x", () => new Response(null, { status: 204 })],
  ["POST", "/task/8x/field/f1", () => Response.json({})],
  ["DELETE", "/task/8x/field/f1", () => Response.json({})],
  ["POST", "/task/8x/tag/web%20app", () => Response.json({})],
  ["GET", "/team", () => Response.json({ teams: [{ id: "t1", name: "Blok" }] })],
  ["GET", "/team/t1/space", () => Response.json({ spaces: [{ id: "s1", name: "Web" }] })],
  ["GET", "/space/s1/list", () => Response.json({ lists: [{ id: "l1", name: "Todo" }] })],
  ["GET", "/space/s1/folder", () => Response.json({ folders: [{ name: "Q1", lists: [{ id: "l2", name: "Launch" }] }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-clickup-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake ClickUp on ${startFake().url}`);
