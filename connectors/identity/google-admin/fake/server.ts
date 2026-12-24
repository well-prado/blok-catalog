// A fake Google Workspace Admin on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the google connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/admin/directory/v1/users", () => Response.json({ id: "1090", primaryEmail: "ada@example.com", name: { givenName: "Ada", familyName: "Lovelace", fullName: "Ada Lovelace" }, isAdmin: false, suspended: false, orgUnitPath: "/", lastLoginTime: "1970-01-01T00:00:00.000Z" })],
  ["PATCH", "/admin/directory/v1/users/1090", () => Response.json({ id: "1090", primaryEmail: "ada@example.com", name: { givenName: "Ada", familyName: "Lovelace", fullName: "Ada Lovelace" }, isAdmin: false, suspended: true, orgUnitPath: "/", lastLoginTime: "1970-01-01T00:00:00.000Z" })],
  ["GET", "/admin/directory/v1/users", () => Response.json({ users: [{ id: "1090", primaryEmail: "ada@example.com", name: { givenName: "Ada", familyName: "Lovelace", fullName: "Ada Lovelace" }, isAdmin: false, suspended: false, orgUnitPath: "/", lastLoginTime: "1970-01-01T00:00:00.000Z" }] })],
  ["POST", "/admin/directory/v1/groups/g1/members", () => Response.json({ id: "m1", email: "ada@example.com", role: "MEMBER", type: "USER" })],
  ["DELETE", "/admin/directory/v1/groups/g1/members/m1", () => new Response(null, { status: 204 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-google-admin-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Google Workspace Admin on ${startFake().url}`);
