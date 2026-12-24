// A fake Twilio on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/calls.ts   (prints its URL; bind it as the twilio connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: 20001, message, status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/2010-04-01/Accounts/fake-twilio-accountsid/Messages.json", () => Response.json({ sid: "SM1", status: "queued" })],
  ["GET", "/2010-04-01/Accounts/fake-twilio-accountsid/Messages.json", () => Response.json({ messages: [{ sid: "SM1", from: "+1", to: "+55", body: "Hi", status: "received", direction: "inbound", date_sent: "Tue, 01 Dec 2026 00:00:00 +0000", num_media: "1" }], next_page_uri: "/2010-04-01/Accounts/AC1/Messages.json?PageToken=x" })],
  ["POST", "/2010-04-01/Accounts/fake-twilio-accountsid/Calls.json", () => Response.json({ sid: "CA1", status: "queued" })],
  ["GET", "/v2/PhoneNumbers/%2B5511999998888", () => Response.json({ valid: true, phone_number: "+5511999998888", national_format: "(11) 99999-8888", country_code: "BR", line_type_intelligence: { type: "mobile", carrier_name: "Vivo" } })],
  ["POST", "/v2/Services/VA1/Verifications", () => Response.json({ sid: "VE1", status: "pending" })],
  ["POST", "/v2/Services/VA1/VerificationCheck", () => Response.json({ sid: "VE1", status: "approved", valid: true })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS10d2lsaW8tYWNjb3VudHNpZDpmYWtlLXR3aWxpby1hdXRodG9rZW4=";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Twilio on ${startFake().url}`);
