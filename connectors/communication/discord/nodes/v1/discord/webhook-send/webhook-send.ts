// discord/webhook-send@1: posts a message through a Discord webhook (Execute Webhook, wait=true for the message id).
// The webhook URL holds its token: it comes only from the step's `discord` connection and never enters an error.
// Discord takes no idempotency key here, so a step that has started before posts nothing and answers maybe_sent.

type Input = { content?: string; username?: string; embeds?: object[] };
type Ctx = { stepStarts?: number | null; connections?: { discord?: { webhookUrl?: string } } };
type Output = { status: "sent" | "maybe_sent"; messageId?: string; channelId?: string; timestamp?: string };

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const hook = ctx.connections?.discord?.webhookUrl;
  if (!hook || !URL.canParse(hook)) throw new Error("the discord connection's webhookUrl field is missing or not a URL");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };

  const url = new URL(hook);
  url.searchParams.set("wait", "true");
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: input.content, username: input.username, embeds: input.embeds }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    // Never the error's own message: it can carry the URL, and the URL carries the webhook's token.
    throw fail("discord_unreachable", `Discord did not answer (${e?.code ?? e?.name}); the message may have been sent`);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.ok) {
    return { status: "sent", messageId: body?.id, channelId: body?.channel_id, timestamp: body?.timestamp };
  }
  const said = typeof body?.message === "string" ? `${body.message} (code ${body.code})` : `HTTP ${res.status}`;
  if (res.status === 429) {
    throw fail("discord_rate_limited", `${said} (retry after ${body?.retry_after ?? res.headers.get("retry-after") ?? "?"} s)`);
  }
  if (res.status >= 400 && res.status < 500) throw fail("discord_refused", said);
  throw fail("discord_unreachable", `${said}; the message may have been sent`);
}
