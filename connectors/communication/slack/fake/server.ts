// A fake Slack (Web API chat.postMessage and chat.update, and an incoming webhook) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL, bot token and webhook URL: bind them as the slack connection's
// apiBase, botToken and webhookUrl)
// Answers follow Slack's documented shapes: the Web API answers HTTP 200 with {ok: false, error} for most refusals
// and 429 with a Retry-After header when rate limited; an incoming webhook answers the plain text "ok", or an error
// word with a 4xx status.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_BOT_TOKEN = "fake-slack-bot-token";
export const FAKE_WEBHOOK_PATH = "/services/T0FAKE/B0FAKE/fakewebhooksecret";
export const UNKNOWN_CHANNEL = "C0UNKNOWN"; // a channel the bot cannot see
export const NAMED_CHANNEL_ID = "C0GENERAL"; // what any "#name" resolves to
export const FAKE_EPOCH = 1_700_000_000;

const refuse = (error: string) => Response.json({ ok: false, error });

export function startFakeSlack() {
  let next = 1;
  let limited: number | null = null; // seconds of the next request's 429, set by limitNext
  const sent = new Map<string, string>(); // `${channel}/${ts}` -> text

  const webApi = (req: Recorded) => {
    const auth = req.headers.get("authorization");
    if (!auth) return refuse("not_authed");
    if (auth !== `Bearer ${FAKE_BOT_TOKEN}`) return refuse("invalid_auth");
    const { channel, ts, text, blocks } = req.body ?? {};
    if (!channel || channel === UNKNOWN_CHANNEL) return refuse("channel_not_found");
    if (!text && !blocks) return refuse("no_text");
    const id = /^[CDG][A-Z0-9]+$/.test(channel) ? channel : NAMED_CHANNEL_ID;
    if (req.path === "/chat.postMessage") {
      const newTs = `${FAKE_EPOCH}.${String(next++).padStart(6, "0")}`;
      sent.set(`${id}/${newTs}`, text);
      return Response.json({ ok: true, channel: id, ts: newTs, message: { type: "message", text, ts: newTs } });
    }
    if (!sent.has(`${id}/${ts}`)) return refuse("message_not_found");
    sent.set(`${id}/${ts}`, text);
    return Response.json({ ok: true, channel: id, ts, text, message: { text } });
  };

  const webhook = (req: Recorded) => {
    if (req.path !== FAKE_WEBHOOK_PATH) return new Response("no_service", { status: 404 });
    if (typeof req.body !== "object" || !req.body) return new Response("invalid_payload", { status: 400 });
    if (!req.body.text && !req.body.blocks) return new Response("no_text", { status: 400 });
    return new Response("ok");
  };

  const fake = startFakeHttp((req) => {
    if (limited !== null) {
      const seconds = limited;
      limited = null;
      const body = req.path.startsWith("/services/") ? "rate_limited" : JSON.stringify({ ok: false, error: "ratelimited" });
      return new Response(body, { status: 429, headers: { "retry-after": String(seconds) } });
    }
    if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
    if (req.path.startsWith("/services/")) return webhook(req);
    if (req.path === "/chat.postMessage" || req.path === "/chat.update") return webApi(req);
    return Response.json({ ok: false, error: "unknown_method" }, { status: 404 });
  });

  return {
    ...fake,
    webhookUrl: `${fake.url}${FAKE_WEBHOOK_PATH}`,
    // The next request answers 429 with this Retry-After (kit's scripted answers carry no headers).
    limitNext: (seconds: number) => void (limited = seconds),
    reset: () => {
      limited = null;
      next = 1;
      sent.clear();
      fake.reset();
    },
  };
}

if (import.meta.main) {
  const fake = startFakeSlack();
  console.log(`fake Slack on ${fake.url}  (botToken: ${FAKE_BOT_TOKEN}, webhookUrl: ${fake.webhookUrl})`);
}
