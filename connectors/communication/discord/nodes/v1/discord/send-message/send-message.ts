// discord/send-message@1: posts a message to a channel with a Discord bot (Create Message).
// The token comes only from the step's `discord` connection. Discord's nonce dedupes for a few minutes only, so a step
// that has started before (ctx.stepStarts > 1: a crash or timeout after it began) posts nothing and answers maybe_sent.
import { fail, refusal, unanswered } from "../lib/errors.ts";

type Input = { channelId: string; content?: string; embeds?: object[] };
type Ctx = {
  stepStarts?: number | null;
  connections?: { discord?: { botToken?: string; apiBase?: string } };
};
type Output = { status: "sent" | "maybe_sent"; channelId: string; messageId?: string; timestamp?: string };

const TIMEOUT_MS = 10_000;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.discord;
  if (!conn?.botToken) throw new Error("the discord connection has no botToken field");
  if (!/^[0-9]+$/.test(input.channelId ?? "")) throw fail("invalid_input", "channelId must be a channel's numeric id");
  if (!input.content && !input.embeds?.length) throw fail("invalid_input", "give content, embeds or both");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", channelId: input.channelId };

  const base = (conn.apiBase ?? "https://discord.com/api/v10").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/channels/${encodeURIComponent(input.channelId)}/messages`, {
      method: "POST",
      headers: { authorization: `Bot ${conn.botToken}`, "content-type": "application/json" },
      body: JSON.stringify({ content: input.content, embeds: input.embeds }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e) {
    throw unanswered(e);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.ok) {
    return { status: "sent", channelId: body?.channel_id ?? input.channelId, messageId: body?.id, timestamp: body?.timestamp };
  }
  throw refusal(res.status, body, res.headers.get("retry-after"));
}
