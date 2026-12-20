// discord/webhook-send@1: posts a message through a Discord webhook (Execute Webhook, wait=true for the message id).
// The webhook URL holds its token: it comes only from the step's `discord` connection and never enters an error.
// Discord takes no idempotency key here, so a step that has started before posts nothing and answers maybe_sent.
import { fail, refusal, unanswered } from "../lib/errors.ts";

type Input = { content?: string; text?: string; username?: string; embeds?: object[]; threadId?: string };
type Ctx = { stepStarts?: number | null; connections?: { discord?: { webhookUrl?: string } } };
type Output = {
  status: "sent" | "maybe_sent";
  messageId?: string;
  channelId?: string;
  timestamp?: string;
  id: string;
  provider: "discord";
};

const TIMEOUT_MS = 10_000;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const hook = ctx.connections?.discord?.webhookUrl;
  if (!hook || !URL.canParse(hook)) throw new Error("the discord connection's webhookUrl field is missing or not a URL");
  const content = input.content ?? input.text; // text: chat/post@1's name for content
  if (!content && !input.embeds?.length) throw fail("invalid_input", "give content (or text), embeds or both");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", id: "", provider: "discord" };

  const url = new URL(hook);
  url.searchParams.set("wait", "true");
  if (input.threadId) url.searchParams.set("thread_id", input.threadId);
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content, username: input.username, embeds: input.embeds }),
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
    const id = typeof body?.id === "string" ? body.id : "";
    return { status: "sent", messageId: body?.id, channelId: body?.channel_id, timestamp: body?.timestamp, id, provider: "discord" };
  }
  throw refusal(res.status, body, res.headers.get("retry-after"));
}
