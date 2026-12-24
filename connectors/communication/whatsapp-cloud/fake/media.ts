// A fake WhatsApp on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/media.ts   (prints its URL; bind it as the whatsapp connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { message, type: "OAuthException", code: ({ 401: 190, 403: 10, 404: 133010 } as Record<number, number>)[status] ?? 100 } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/fake-whatsapp-cloud-phonenumberid/messages", () => Response.json({ messaging_product: "whatsapp", contacts: [{ input: "5511999990000", wa_id: "5511999990000" }], messages: [{ id: "wamid.1" }] })],
  ["POST", "/fake-whatsapp-cloud-phonenumberid/media", () => Response.json({ id: "m1" })],
  ["GET", "/m1", (req) => Response.json({ id: "m1", url: `http://${req.headers.get("host")}/file/m1`, mime_type: "text/plain", file_size: 2 })],
  ["GET", "/file/m1", () => new Response("hi")],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-whatsapp-cloud-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake WhatsApp on ${startFake().url}`);
