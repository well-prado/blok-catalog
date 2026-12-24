// A fake ActiveCampaign on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the activecampaign connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/3/contact/sync", () => Response.json({ contact: { id: "7", email: "ada@example.com" } }, { status: 201 })],
  ["POST", "/api/3/contactTags", () => Response.json({ contactTag: { id: "11", contact: "7", tag: "3" } }, { status: 201 })],
  ["POST", "/api/3/contactLists", () => Response.json({ contactList: { id: "1", list: "2", contact: "7", status: 1 } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("api-token") === "fake-activecampaign-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake ActiveCampaign on ${startFake().url}`);
