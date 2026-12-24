// A fake the Google People API on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the google connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const PERSON = { resourceName: "people/c1", etag: "e1", names: [{ displayName: "Ada Lovelace", givenName: "Ada", familyName: "Lovelace" }], emailAddresses: [{ value: "ada@example.com" }], phoneNumbers: [{ value: "+5511999990000" }], organizations: [{ name: "Analytical", title: "Engineer" }] };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/people:createContact", () => Response.json(PERSON)],
  ["GET", "/v1/people/c1", () => Response.json(PERSON)],
  ["PATCH", "/v1/people/c1:updateContact", () => Response.json(PERSON)],
  ["GET", "/v1/people:searchContacts", () => Response.json({ results: [{ person: PERSON }] })],
  ["GET", "/v1/people/me/connections", () => Response.json({ connections: [PERSON], nextPageToken: "n1" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-google-contacts-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake the Google People API on ${startFake().url}`);
