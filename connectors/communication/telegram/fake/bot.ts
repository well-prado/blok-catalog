// A fake Telegram on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/bot.ts   (prints its URL; bind it as the telegram connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ ok: false, error_code: status, description: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/botfake-telegram-token/sendPhoto", () => Response.json({ ok: true, result: { message_id: 7, date: 1796119200, chat: { id: 42, type: "private" } } })],
  ["POST", "/botfake-telegram-token/sendDocument", () => Response.json({ ok: true, result: { message_id: 7, date: 1796119200, chat: { id: 42, type: "private" } } })],
  ["POST", "/botfake-telegram-token/editMessageText", () => Response.json({ ok: true, result: { message_id: 7, date: 1796119200, chat: { id: 42, type: "private" } } })],
  ["POST", "/botfake-telegram-token/deleteMessage", () => Response.json({ ok: true, result: true })],
  ["POST", "/botfake-telegram-token/answerCallbackQuery", () => Response.json({ ok: true, result: true })],
  ["POST", "/botfake-telegram-token/getFile", () => Response.json({ ok: true, result: { file_id: "f1", file_size: 2, file_path: "documents/a.txt" } })],
  ["GET", "/file/botfake-telegram-token/documents/a.txt", () => new Response("hi")],
  ["POST", "/botfake-telegram-token/setWebhook", () => Response.json({ ok: true, result: true })],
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
