// A fake Telegram Bot API (sendMessage) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the telegram connection's apiBase and token)
// Answers follow the Bot API's documented shape: {ok, result} or {ok: false, error_code, description, parameters?}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "123456:fake-telegram-token";
export const UNKNOWN_CHAT = "-404"; // a chat the bot cannot reach
export const FAKE_DATE = 1_700_000_000;

const refuse = (status: number, description: string) =>
  Response.json({ ok: false, error_code: status, description }, { status });

export function startFakeTelegram() {
  let nextMessageId = 1;
  return startFakeHttp((req) => {
    const m = /^\/bot([^/]+)\/([A-Za-z]+)$/.exec(req.path);
    if (!m || req.method !== "POST" || m[2] !== "sendMessage") return refuse(404, "Not Found");
    if (m[1] !== FAKE_TOKEN) return refuse(401, "Unauthorized");
    const { chat_id, text } = req.body ?? {};
    if (!text) return refuse(400, "Bad Request: message text is empty");
    if (chat_id === undefined || String(chat_id) === UNKNOWN_CHAT) return refuse(400, "Bad Request: chat not found");
    const id = /^-?\d+$/.test(String(chat_id)) ? Number(chat_id) : -1001; // an @channel resolves to its numeric id
    return Response.json({
      ok: true,
      result: { message_id: nextMessageId++, date: FAKE_DATE, chat: { id, type: "private" }, text },
    });
  });
}

if (import.meta.main) {
  const fake = startFakeTelegram();
  console.log(`fake Telegram on ${fake.url}  (token: ${FAKE_TOKEN})`);
}
