// A fake Mailchimp on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the mailchimp connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ type: "about:blank", title: "Refused", status, detail: message, instance: "x" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["PUT", "/3.0/lists/*/members/*", () => Response.json({ id: "m1", status: "pending" })],
  ["POST", "/3.0/lists/*/members/*/tags", () => new Response(null, { status: 204 })],
  ["GET", "/3.0/lists/*/members/*", () => Response.json({ id: "m1", status: "subscribed", merge_fields: { FNAME: "Ada" }, tags: [{ id: 1, name: "vip" }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === `Basic ${btoa("any:fake-apikey-us21")}`;

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Mailchimp on ${startFake().url}`);
