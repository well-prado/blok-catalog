// A fake Keap on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the keap connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: 1740, message, status: "x", details: [] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/contacts", () => Response.json({ id: "7", given_name: "Ada", family_name: "Lovelace", email_addresses: [{ email: "ada@example.com", field: "EMAIL1" }], phone_numbers: [{ number: "+5511999990000", field: "PHONE1" }], tag_ids: ["3"] }, { status: 201 })],
  ["GET", "/contacts", () => Response.json({ contacts: [{ id: "7", given_name: "Ada", family_name: "Lovelace", email_addresses: [{ email: "ada@example.com", field: "EMAIL1" }], phone_numbers: [{ number: "+5511999990000", field: "PHONE1" }], tag_ids: ["3"] }], next_page_token: "" })],
  ["POST", "/tags/3/contacts:applyTags", () => Response.json({ results: { "7": "SUCCESS" } })],
  ["POST", "/contacts/7/notes", () => Response.json({ id: "55", text: "Called" }, { status: 201 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-keap-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Keap on ${startFake().url}`);
