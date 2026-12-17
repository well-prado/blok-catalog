// A fake Discord (Execute Webhook and Create Message) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints the webhookUrl, apiBase and botToken to bind as the discord connection)
// Answers follow Discord's documented shapes: a message object; {message, code} on a 4xx; a 429 says retry_after
// (seconds) in its body as well as in its Retry-After header.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_BOT_TOKEN = "fake-discord-bot-token";
export const FAKE_WEBHOOK_ID = "1100000000000000001";
export const FAKE_WEBHOOK_TOKEN = "fake-discord-webhook-token";
export const FAKE_WEBHOOK_CHANNEL = "1200000000000000001"; // the channel the webhook posts to
export const UNKNOWN_CHANNEL = "1200000000000000404";
export const FAKE_TIMESTAMP = "2026-12-17T12:00:00.000000+00:00";

const refuse = (status: number, message: string, code: number) => Response.json({ message, code }, { status });

export function startFakeDiscord() {
  let next = 1;

  // Discord's checks on a message body, the same for both endpoints.
  const invalid = (body: any) => {
    if (typeof body?.content === "string" && body.content.length > 2000) {
      return Response.json(
        { message: "Invalid Form Body", code: 50035, errors: { content: { _errors: [{ code: "BASE_TYPE_MAX_LENGTH" }] } } },
        { status: 400 },
      );
    }
    if (!body?.content && !body?.embeds?.length) return refuse(400, "Cannot send an empty message", 50006);
    return null;
  };
  const message = (channelId: string, body: any, author: object) =>
    Response.json({
      id: String(1300000000000000000n + BigInt(next++)),
      type: 0,
      channel_id: channelId,
      content: body.content ?? "",
      embeds: body.embeds ?? [],
      author,
      timestamp: FAKE_TIMESTAMP,
    });

  const webhook = (req: Recorded, id: string, token: string) => {
    if (id !== FAKE_WEBHOOK_ID) return refuse(404, "Unknown Webhook", 10015);
    if (token !== FAKE_WEBHOOK_TOKEN) return refuse(401, "Invalid Webhook Token", 50027);
    const bad = invalid(req.body);
    if (bad) return bad;
    if (req.query.get("wait") !== "true") return new Response(null, { status: 204 });
    const author = { id: FAKE_WEBHOOK_ID, username: req.body.username ?? "Captain Hook", bot: true };
    return message(FAKE_WEBHOOK_CHANNEL, req.body, author);
  };

  const createMessage = (req: Recorded, channelId: string) => {
    if (req.headers.get("authorization") !== `Bot ${FAKE_BOT_TOKEN}`) return refuse(401, "401: Unauthorized", 0);
    if (!/^\d+$/.test(channelId)) return refuse(400, "Invalid Form Body", 50035); // "Value is not snowflake."
    if (channelId === UNKNOWN_CHANNEL) return refuse(404, "Unknown Channel", 10003);
    return invalid(req.body) ?? message(channelId, req.body, { id: "1400000000000000001", username: "fake-bot", bot: true });
  };

  return startFakeHttp((req) => {
    let m = /^\/api\/webhooks\/([^/]+)\/([^/]+)$/.exec(req.path);
    if (m && req.method === "POST") return webhook(req, m[1]!, m[2]!);
    m = /^\/api\/v10\/channels\/([^/]+)\/messages$/.exec(req.path);
    if (m && req.method === "POST") return createMessage(req, m[1]!);
    return refuse(404, "404: Not Found", 0);
  });
}

if (import.meta.main) {
  const fake = startFakeDiscord();
  console.log(
    `fake Discord: webhookUrl ${fake.url}/api/webhooks/${FAKE_WEBHOOK_ID}/${FAKE_WEBHOOK_TOKEN}  ` +
      `apiBase ${fake.url}/api/v10  botToken ${FAKE_BOT_TOKEN}`,
  );
}
