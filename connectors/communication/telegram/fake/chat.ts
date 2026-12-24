// A fake Telegram on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/chat.ts   (prints its URL; bind it as the telegram connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ ok: false, error_code: status, description: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/botfake-telegram-token/sendChatAction", () => Response.json({ ok: true, result: true })],
  ["POST", "/botfake-telegram-token/sendLocation", () => Response.json({ ok: true, result: { message_id: 7, date: 1796119200, chat: { id: 42, type: "private" } } })],
  ["POST", "/botfake-telegram-token/sendPoll", () => Response.json({ ok: true, result: { message_id: 7, poll: { id: "900" } } })],
  ["POST", "/botfake-telegram-token/pinChatMessage", () => Response.json({ ok: true, result: true })],
  ["POST", "/botfake-telegram-token/unpinChatMessage", () => Response.json({ ok: true, result: true })],
  ["POST", "/botfake-telegram-token/getChatMember", () => Response.json({ ok: true, result: { status: "member", user: { id: 5, first_name: "Ada", username: "ada" } } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => /^\/(file\/)?botfake-telegram-token\//.test(req.path);

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Telegram on ${startFake().url}`);
